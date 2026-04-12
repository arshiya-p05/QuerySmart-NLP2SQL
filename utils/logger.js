/**
 * Query Logger Utility
 * Logs all query attempts, executions, and admin activities
 */

const db = require('../config/database');

/**
 * Log query execution attempt
 */
const logQuery = async ({
  userId,
  username,
  role,
  naturalLanguageQuery,
  generatedSQL,
  queryType,
  executionStatus,
  executionResult = null,
  errorMessage = null,
  executionTimeMs = null,
  ipAddress = null
}) => {
  try {
    await db.query(`
      INSERT INTO query_logs (
        user_id, username, role, natural_language_query, generated_sql,
        query_type, execution_status, execution_result, error_message,
        execution_time_ms, ip_address, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      userId, username, role, naturalLanguageQuery, generatedSQL,
      queryType, executionStatus, executionResult, errorMessage,
      executionTimeMs, ipAddress, new Date().toISOString()
    ]);
    
    console.log(`📝 Query logged: ${username} (${role}) - ${queryType} - ${executionStatus}`);
  } catch (error) {
    console.error('❌ Failed to log query:', error.message);
  }
};

/**
 * Log blocked query attempt
 */
const logBlockedQuery = async ({
  userId,
  username,
  role,
  naturalLanguageQuery,
  sqlQuery,
  queryType,
  reason
}) => {
  try {
    await logQuery({
      userId,
      username,
      role,
      naturalLanguageQuery,
      generatedSQL: sqlQuery,
      queryType,
      executionStatus: 'blocked',
      errorMessage: reason
    });
    
    console.log(`🚫 Blocked query logged: ${username} attempted ${queryType}`);
  } catch (error) {
    console.error('❌ Failed to log blocked query:', error.message);
  }
};

/**
 * Log admin activity
 */
const logAdminActivity = async ({
  adminId,
  actionType,
  targetTable = null,
  affectedRows = null,
  sqlQuery,
  ipAddress = null
}) => {
  try {
    await db.query(`
      INSERT INTO admin_activity_log (
        admin_id, action_type, target_table, affected_rows, sql_query, ip_address, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
    `, [adminId, actionType, targetTable, affectedRows, sqlQuery, ipAddress, new Date().toISOString()]);
    
    console.log(`👑 Admin activity logged: ${actionType} - ${affectedRows || 0} rows affected`);
  } catch (error) {
    console.error('❌ Failed to log admin activity:', error.message);
  }
};

/**
 * Log unauthorized access attempt
 */
const logUnauthorizedAccess = async ({
  userId,
  username,
  role,
  attemptedRoute,
  method
}) => {
  try {
    console.log(`⚠️ Unauthorized access attempt: ${username} (${role}) tried to access ${method} ${attemptedRoute}`);
    
    // You can store this in a separate table if needed
    // For now, just console log
  } catch (error) {
    console.error('❌ Failed to log unauthorized access:', error.message);
  }
};

/**
 * Log dangerous query attempt
 */
const logDangerousQuery = async ({
  userId,
  username,
  role,
  sqlQuery,
  dangerousPattern
}) => {
  try {
    console.log(`⚠️ Dangerous query blocked: ${username} (${role}) - Pattern: ${dangerousPattern}`);
    console.log(`   SQL: ${sqlQuery.substring(0, 100)}...`);
    
    // Log as blocked query
    await logQuery({
      userId,
      username,
      role,
      naturalLanguageQuery: 'N/A',
      generatedSQL: sqlQuery,
      queryType: 'OTHER',
      executionStatus: 'blocked',
      errorMessage: `Dangerous pattern detected: ${dangerousPattern}`
    });
  } catch (error) {
    console.error('❌ Failed to log dangerous query:', error.message);
  }
};

/**
 * Get query statistics for a user
 */
const getUserQueryStats = async (userId) => {
  try {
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
        AVG(execution_time_ms) as avg_execution_time,
        MAX(created_at) as last_query_time
      FROM query_logs
      WHERE user_id = ?
    `, [userId]);
    
    return stats[0];
  } catch (error) {
    console.error('❌ Failed to get user stats:', error.message);
    return null;
  }
};

/**
 * Get recent queries for a user
 */
const getRecentQueries = async (userId, limit = 10) => {
  try {
    const [queries] = await db.query(`
      SELECT 
        natural_language_query,
        generated_sql,
        query_type,
        execution_status,
        execution_time_ms,
        created_at
      FROM query_logs
      WHERE user_id = ?
      ORDER BY created_at DESC
      LIMIT ?
    `, [userId, limit]);
    
    return queries;
  } catch (error) {
    console.error('❌ Failed to get recent queries:', error.message);
    return [];
  }
};

/**
 * Get all blocked queries (for admin review)
 */
const getBlockedQueries = async (limit = 50) => {
  try {
    const [queries] = await db.query(`
      SELECT 
        username,
        role,
        natural_language_query,
        generated_sql,
        query_type,
        error_message,
        created_at
      FROM query_logs
      WHERE execution_status = 'blocked'
      ORDER BY created_at DESC
      LIMIT ?
    `, [limit]);
    
    return queries;
  } catch (error) {
    console.error('❌ Failed to get blocked queries:', error.message);
    return [];
  }
};

/**
 * Clean old logs (run periodically)
 */
const cleanOldLogs = async (daysToKeep = 90) => {
  try {
    const [result] = await db.query(`
      DELETE FROM query_logs 
      WHERE created_at < DATE_SUB(NOW(), INTERVAL ? DAY)
    `, [daysToKeep]);
    
    console.log(`🧹 Cleaned ${result.affectedRows} old log entries`);
    return result.affectedRows;
  } catch (error) {
    console.error('❌ Failed to clean old logs:', error.message);
    return 0;
  }
};

module.exports = {
  logQuery,
  logBlockedQuery,
  logAdminActivity,
  logUnauthorizedAccess,
  logDangerousQuery,
  getUserQueryStats,
  getRecentQueries,
  getBlockedQueries,
  cleanOldLogs
};
