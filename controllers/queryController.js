/**
 * Query Controller
 * Handles NLP-to-SQL conversion and execution with role-based access control
 */

const db = require('../config/database');
const nlpParser = require('../utils/nlpParser');
const { detectQueryType } = require('../middleware/roleCheck');
const logger = require('../utils/logger');

/**
 * Process natural language query
 * Converts NL to SQL and executes based on user role
 */
const processQuery = async (req, res) => {
  const startTime = Date.now();
  
  try {
    const { naturalLanguageQuery } = req.body;
    const user = req.user;
    
    if (!naturalLanguageQuery || !naturalLanguageQuery.trim()) {
      return res.status(400).json({
        success: false,
        error: 'Query is required',
        message: 'Please provide a natural language query'
      });
    }
    
    console.log(`📝 Processing query from ${user.username} (${user.role}): "${naturalLanguageQuery}"`);
    
    // Step 1: Convert NL to SQL using AI/NLP
    const { sql, explanation, error: nlpError } = await nlpParser.convertToSQL(naturalLanguageQuery);
    
    if (nlpError) {
      await logger.logQuery({
        userId: user.id,
        username: user.username,
        role: user.role,
        naturalLanguageQuery,
        generatedSQL: null,
        queryType: 'OTHER',
        executionStatus: 'error',
        errorMessage: nlpError,
        ipAddress: req.userIP
      });
      
      return res.status(400).json({
        success: false,
        error: 'Failed to generate SQL',
        message: nlpError
      });
    }
    
    // Step 2: Detect query type
    const queryType = detectQueryType(sql);
    console.log(`🔍 Detected query type: ${queryType}`);
    
    // Step 3: Check if user role allows this query type
    const isAdmin = user.role === 'admin';
    const isSelectQuery = queryType === 'SELECT';
    const canExecute = isAdmin || isSelectQuery;
    
    if (!canExecute) {
      // User tried to execute non-SELECT query
      console.log(`🚫 Blocked ${queryType} query from user: ${user.username}`);
      
      await logger.logQuery({
        userId: user.id,
        username: user.username,
        role: user.role,
        naturalLanguageQuery,
        generatedSQL: sql,
        queryType,
        executionStatus: 'blocked',
        errorMessage: 'Insufficient permissions',
        ipAddress: req.userIP
      });
      
      return res.status(403).json({
        success: false,
        blocked: true,
        message: `This operation requires admin privileges. ${queryType} queries are not allowed for regular users.`,
        naturalLanguageQuery,
        generatedSQL: sql,
        explanation,
        queryType,
        userRole: user.role,
        requiredRole: 'admin',
        note: 'The SQL query has been generated for learning purposes only. It was not executed.'
      });
    }
    
    // Step 4: Execute query (user has permission)
    console.log(`✅ Executing ${queryType} query for ${user.username}`);
    
    try {
      const [results] = await db.query(sql);
      const executionTime = Date.now() - startTime;
      
      console.log(`✅ Query executed successfully in ${executionTime}ms`);
      
      // Log successful execution
      await logger.logQuery({
        userId: user.id,
        username: user.username,
        role: user.role,
        naturalLanguageQuery,
        generatedSQL: sql,
        queryType,
        executionStatus: 'executed',
        executionResult: JSON.stringify(results).substring(0, 1000), // Limit size
        executionTimeMs: executionTime,
        ipAddress: req.userIP
      });
      
      // Log admin activity for non-SELECT queries
      if (isAdmin && queryType !== 'SELECT') {
        await logger.logAdminActivity({
          adminId: user.id,
          actionType: queryType,
          sqlQuery: sql,
          affectedRows: results.affectedRows || results.length,
          ipAddress: req.userIP
        });
      }
      
      return res.json({
        success: true,
        executed: true,
        naturalLanguageQuery,
        generatedSQL: sql,
        explanation,
        queryType,
        results: {
          data: results,
          rowCount: Array.isArray(results) ? results.length : results.affectedRows || 0,
          columns: Array.isArray(results) && results.length > 0 ? Object.keys(results[0]) : []
        },
        executionTime: `${executionTime}ms`,
        userRole: user.role
      });
      
    } catch (execError) {
      console.error('❌ Query execution error:', execError);
      
      await logger.logQuery({
        userId: user.id,
        username: user.username,
        role: user.role,
        naturalLanguageQuery,
        generatedSQL: sql,
        queryType,
        executionStatus: 'error',
        errorMessage: execError.message,
        ipAddress: req.userIP
      });
      
      return res.status(500).json({
        success: false,
        error: 'Query execution failed',
        message: execError.message,
        naturalLanguageQuery,
        generatedSQL: sql,
        queryType
      });
    }
    
  } catch (error) {
    console.error('❌ Process query error:', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to process query',
      message: error.message
    });
  }
};

/**
 * Get user's query history
 */
const getQueryHistory = async (req, res) => {
  try {
    const userId = req.user.id;
    const { limit = 50, offset = 0, queryType, executionStatus } = req.query;
    
    let query = 'SELECT * FROM query_logs WHERE user_id = ?';
    const params = [userId];
    
    if (queryType) {
      query += ' AND query_type = ?';
      params.push(queryType);
    }
    
    if (executionStatus) {
      query += ' AND execution_status = ?';
      params.push(executionStatus);
    }
    
    query += ' ORDER BY created_at DESC LIMIT ? OFFSET ?';
    params.push(parseInt(limit), parseInt(offset));
    
    const [history] = await db.query(query, params);
    
    return res.json({
      success: true,
      history,
      count: history.length
    });
    
  } catch (error) {
    console.error('Get history error:', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to fetch query history',
      message: error.message
    });
  }
};

/**
 * Get query statistics for user
 */
const getQueryStats = async (req, res) => {
  try {
    const userId = req.user.id;
    
    const [stats] = await db.query(`
      SELECT 
        COUNT(*) as total_queries,
        SUM(CASE WHEN query_type = 'SELECT' THEN 1 ELSE 0 END) as select_queries,
        SUM(CASE WHEN query_type = 'INSERT' THEN 1 ELSE 0 END) as insert_queries,
        SUM(CASE WHEN query_type = 'UPDATE' THEN 1 ELSE 0 END) as update_queries,
        SUM(CASE WHEN query_type = 'DELETE' THEN 1 ELSE 0 END) as delete_queries,
        SUM(CASE WHEN execution_status = 'executed' THEN 1 ELSE 0 END) as executed_queries,
        SUM(CASE WHEN execution_status = 'blocked' THEN 1 ELSE 0 END) as blocked_queries,
        SUM(CASE WHEN execution_status = 'error' THEN 1 ELSE 0 END) as error_queries,
        AVG(execution_time_ms) as avg_execution_time
      FROM query_logs
      WHERE user_id = ?
    `, [userId]);
    
    return res.json({
      success: true,
      stats: stats[0]
    });
    
  } catch (error) {
    console.error('Get stats error:', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to fetch statistics',
      message: error.message
    });
  }
};

module.exports = {
  processQuery,
  getQueryHistory,
  getQueryStats
};
