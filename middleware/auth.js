/**
 * JWT Authentication Middleware
 * Verifies JWT tokens and attaches user info to request
 */

const jwt = require('jsonwebtoken');
const db = require('../config/database');

const JWT_SECRET = process.env.JWT_SECRET || 'your-super-secret-jwt-key-change-in-production';
const JWT_EXPIRES_IN = '24h';
const REFRESH_TOKEN_EXPIRES_IN = '7d';

/**
 * Generate JWT access token
 */
const generateAccessToken = (user) => {
  return jwt.sign(
    {
      id: user.id,
      username: user.username,
      email: user.email,
      role: user.role
    },
    JWT_SECRET,
    { expiresIn: JWT_EXPIRES_IN }
  );
};

/**
 * Generate refresh token
 */
const generateRefreshToken = (user) => {
  return jwt.sign(
    { id: user.id },
    JWT_SECRET,
    { expiresIn: REFRESH_TOKEN_EXPIRES_IN }
  );
};

/**
 * Verify JWT token
 */
const verifyToken = (token) => {
  try {
    return jwt.verify(token, JWT_SECRET);
  } catch (error) {
    return null;
  }
};

/**
 * Middleware: Authenticate user via JWT
 */
const authenticateToken = async (req, res, next) => {
  try {
    // Get token from header
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1]; // Bearer TOKEN
    
    if (!token) {
      return res.status(401).json({
        success: false,
        error: 'Access token required',
        message: 'Please provide a valid authentication token'
      });
    }
    
    // Verify token
    const decoded = verifyToken(token);
    
    if (!decoded) {
      return res.status(403).json({
        success: false,
        error: 'Invalid or expired token',
        message: 'Your session has expired. Please login again.'
      });
    }
    
    // Check if user still exists and is active
    const [users] = await db.query(
      'SELECT id, username, email, role, is_active FROM users WHERE id = ? AND is_active = TRUE',
      [decoded.id]
    );
    
    if (users.length === 0) {
      return res.status(403).json({
        success: false,
        error: 'User not found or inactive',
        message: 'Your account is no longer active'
      });
    }
    
    // Attach user info to request
    req.user = {
      id: users[0].id,
      username: users[0].username,
      email: users[0].email,
      role: users[0].role
    };
    
    // Store IP address for logging
    req.userIP = req.ip || req.connection.remoteAddress;
    
    next();
    
  } catch (error) {
    console.error('Authentication error:', error);
    return res.status(500).json({
      success: false,
      error: 'Authentication failed',
      message: error.message
    });
  }
};

/**
 * Middleware: Optional authentication (doesn't fail if no token)
 */
const optionalAuth = async (req, res, next) => {
  try {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];
    
    if (token) {
      const decoded = verifyToken(token);
      if (decoded) {
        const [users] = await db.query(
          'SELECT id, username, email, role, is_active FROM users WHERE id = ? AND is_active = TRUE',
          [decoded.id]
        );
        
        if (users.length > 0) {
          req.user = {
            id: users[0].id,
            username: users[0].username,
            email: users[0].email,
            role: users[0].role
          };
        }
      }
    }
    
    next();
  } catch (error) {
    // Continue without authentication
    next();
  }
};

/**
 * Store refresh token in database
 */
const storeRefreshToken = async (userId, refreshToken) => {
  const expiresAt = new Date();
  expiresAt.setDate(expiresAt.getDate() + 7); // 7 days
  
  await db.query(
    'INSERT INTO refresh_tokens (user_id, token, expires_at, created_at) VALUES (?, ?, ?, ?)',
    [userId, refreshToken, expiresAt.toISOString(), new Date().toISOString()]
  );
};

/**
 * Validate refresh token
 */
const validateRefreshToken = async (refreshToken) => {
  try {
    const decoded = verifyToken(refreshToken);
    if (!decoded) return null;
    
    const [tokens] = await db.query(
      'SELECT user_id FROM refresh_tokens WHERE token = ? AND expires_at > ?',
      [refreshToken, new Date().toISOString()]
    );
    
    if (tokens.length === 0) return null;
    
    return tokens[0].user_id;
  } catch (error) {
    return null;
  }
};

/**
 * Revoke refresh token
 */
const revokeRefreshToken = async (refreshToken) => {
  await db.query('DELETE FROM refresh_tokens WHERE token = ?', [refreshToken]);
};

/**
 * Revoke all user tokens (logout from all devices)
 */
const revokeAllUserTokens = async (userId) => {
  await db.query('DELETE FROM refresh_tokens WHERE user_id = ?', [userId]);
};

/**
 * Clean expired tokens (run periodically)
 */
const cleanExpiredTokens = async () => {
  await db.query('DELETE FROM refresh_tokens WHERE expires_at < ?', [new Date().toISOString()]);
};

module.exports = {
  authenticateToken,
  optionalAuth,
  generateAccessToken,
  generateRefreshToken,
  verifyToken,
  storeRefreshToken,
  validateRefreshToken,
  revokeRefreshToken,
  revokeAllUserTokens,
  cleanExpiredTokens
};
