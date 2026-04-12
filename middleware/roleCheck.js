/**
 * Role-Based Access Control Middleware
 * Enforces permissions based on user role and query type
 */

const logger = require('../utils/logger');

/**
 * Detect SQL query type from natural language or SQL
 */
const detectQueryType = (input) => {
  const inputLower = input.toLowerCase().trim();
  
  // Check for explicit SQL keywords
  if (inputLower.startsWith('select')) return 'SELECT';
  if (inputLower.startsWith('insert')) return 'INSERT';
  if (inputLower.startsWith('update')) return 'UPDATE';
  if (inputLower.startsWith('delete')) return 'DELETE';
  if (inputLower.startsWith('drop')) return 'DROP';
  if (inputLower.startsWith('alter')) return 'ALTER';
  if (inputLower.startsWith('create')) return 'CREATE';
  
  // Check natural language patterns
  const insertPatterns = ['add', 'insert', 'create new', 'add new'];
  const updatePatterns = ['update', 'modify', 'change', 'edit', 'set'];
  const deletePatterns = ['delete', 'remove', 'drop'];
  const selectPatterns = ['show', 'display', 'get', 'find', 'list', 'count', 'average', 'sum'];
  
  if (insertPatterns.some(p => inputLower.includes(p))) return 'INSERT';
  if (updatePatterns.some(p => inputLower.includes(p))) return 'UPDATE';
  if (deletePatterns.some(p => inputLower.includes(p))) return 'DELETE';
  if (selectPatterns.some(p => inputLower.includes(p))) return 'SELECT';
  
  return 'OTHER';
};

/**
 * Check if user has permission to execute query type
 */
const hasPermission = (role, queryType) => {
  const permissions = {
    admin: ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'CREATE', 'DROP', 'ALTER'],
    user: ['SELECT']
  };
  
  return permissions[role]?.includes(queryType) || false;
};

/**
 * Middleware: Check role-based permissions
 */
const checkPermission = async (req, res, next) => {
  try {
    const { naturalLanguageQuery, sqlQuery } = req.body;
    const userRole = req.user.role; // Set by auth middleware
    
    // Detect query type from natural language or SQL
    const queryType = detectQueryType(sqlQuery || naturalLanguageQuery);
    
    // Store query type in request for logging
    req.queryType = queryType;
    
    // Check if user has permission
    const allowed = hasPermission(userRole, queryType);
    
    if (!allowed) {
      // Log blocked attempt
      logger.logBlockedQuery({
        userId: req.user.id,
        username: req.user.username,
        role: userRole,
        naturalLanguageQuery,
        sqlQuery,
        queryType,
        reason: 'Insufficient permissions'
      });
      
      return res.status(403).json({
        success: false,
        blocked: true,
        message: `This operation requires admin privileges. ${queryType} queries are not allowed for users.`,
        queryType,
        generatedSQL: sqlQuery,
        explanation: `Your query was identified as a ${queryType} operation. Only admins can execute ${queryType} queries. The SQL has been generated for learning purposes only.`,
        userRole,
        requiredRole: 'admin'
      });
    }
    
    // User has permission, proceed
    req.allowed = true;
    next();
    
  } catch (error) {
    console.error('Permission check error:', error);
    return res.status(500).json({
      success: false,
      error: 'Permission check failed',
      message: error.message
    });
  }
};

/**
 * Middleware: Admin-only routes
 */
const requireAdmin = (req, res, next) => {
  if (req.user.role !== 'admin') {
    logger.logUnauthorizedAccess({
      userId: req.user.id,
      username: req.user.username,
      role: req.user.role,
      attemptedRoute: req.originalUrl,
      method: req.method
    });
    
    return res.status(403).json({
      success: false,
      error: 'Admin access required',
      message: 'This endpoint is restricted to administrators only.'
    });
  }
  next();
};

/**
 * Middleware: Validate SQL query for dangerous operations
 */
const validateSQL = (req, res, next) => {
  try {
    const { sqlQuery } = req.body;
    
    if (!sqlQuery) {
      return res.status(400).json({
        success: false,
        error: 'SQL query is required'
      });
    }
    
    const sqlLower = sqlQuery.toLowerCase().trim();
    
    // Block dangerous operations even for admins
    const dangerousPatterns = [
      'drop database',
      'drop schema',
      'truncate',
      'grant',
      'revoke',
      'shutdown',
      'exec',
      'execute',
      'xp_',
      'sp_',
      '--',
      '/*',
      '*/',
      'union',
      'information_schema',
      'mysql.user'
    ];
    
    for (const pattern of dangerousPatterns) {
      if (sqlLower.includes(pattern)) {
        logger.logDangerousQuery({
          userId: req.user.id,
          username: req.user.username,
          role: req.user.role,
          sqlQuery,
          dangerousPattern: pattern
        });
        
        return res.status(403).json({
          success: false,
          error: 'Dangerous SQL operation detected',
          message: `Query contains potentially dangerous operation: "${pattern}". This operation is blocked for security reasons.`,
          pattern
        });
      }
    }
    
    next();
    
  } catch (error) {
    console.error('SQL validation error:', error);
    return res.status(500).json({
      success: false,
      error: 'SQL validation failed',
      message: error.message
    });
  }
};

/**
 * Get user permissions info
 */
const getPermissions = (role) => {
  const permissions = {
    admin: {
      canSelect: true,
      canInsert: true,
      canUpdate: true,
      canDelete: true,
      canCreate: true,
      canDrop: false, // Still restricted
      canAlter: true,
      description: 'Full database access (except DROP DATABASE)'
    },
    user: {
      canSelect: true,
      canInsert: false,
      canUpdate: false,
      canDelete: false,
      canCreate: false,
      canDrop: false,
      canAlter: false,
      description: 'Read-only access (SELECT queries only)'
    }
  };
  
  return permissions[role] || permissions.user;
};

module.exports = {
  checkPermission,
  requireAdmin,
  validateSQL,
  detectQueryType,
  hasPermission,
  getPermissions
};
