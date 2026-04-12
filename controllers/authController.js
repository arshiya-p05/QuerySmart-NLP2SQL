/**
 * Authentication Controller
 * Handles user registration, login, and token management
 */

const bcrypt = require('bcryptjs');
const db = require('../config/database');
const {
  generateAccessToken,
  generateRefreshToken,
  storeRefreshToken,
  validateRefreshToken,
  revokeRefreshToken,
  revokeAllUserTokens
} = require('../middleware/auth');

/**
 * Register new user
 */
const register = async (req, res) => {
  try {
    const { username, password, email } = req.body;
    
    // Validation
    if (!username || !password) {
      return res.status(400).json({
        success: false,
        error: 'Username and password are required',
        message: 'Please provide username and password'
      });
    }
    
    // Username validation
    if (username.length < 3 || username.length > 50) {
      return res.status(400).json({
        success: false,
        error: 'Invalid username',
        message: 'Username must be between 3 and 50 characters'
      });
    }
    
    if (!/^[a-zA-Z0-9_]+$/.test(username)) {
      return res.status(400).json({
        success: false,
        error: 'Invalid username',
        message: 'Username can only contain letters, numbers, and underscores'
      });
    }
    
    // Password validation (keep it simple like before)
    if (password.length < 6) {
      return res.status(400).json({
        success: false,
        error: 'Weak password',
        message: 'Password must be at least 6 characters long'
      });
    }
    
    // Email is optional - generate one if not provided
    const userEmail = email || `${username}@local.app`;
    
    // Check if user already exists
    const [existingUsers] = await db.query(
      'SELECT id FROM users WHERE username = ?',
      [username]
    );
    
    if (existingUsers.length > 0) {
      return res.status(409).json({
        success: false,
        error: 'User already exists',
        message: 'Username is already registered'
      });
    }
    
    // Hash password
    const passwordHash = await bcrypt.hash(password, 10);
    
    // Insert user (default role is 'user')
    const [result] = await db.query(
      'INSERT INTO users (username, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)',
      [username, userEmail, passwordHash, 'user', new Date().toISOString()]
    );
    
    const userId = result.insertId;
    
    // Generate tokens
    const accessToken = generateAccessToken({
      id: userId,
      username,
      email: userEmail,
      role: 'user'
    });
    
    const refreshToken = generateRefreshToken({ id: userId });
    
    // Store refresh token
    await storeRefreshToken(userId, refreshToken);
    
    console.log(`✅ New user registered: ${username} (ID: ${userId})`);
    
    return res.status(201).json({
      success: true,
      message: 'User registered successfully',
      user: {
        id: userId,
        username,
        email: userEmail,
        role: 'user'
      },
      accessToken,
      refreshToken
    });
    
  } catch (error) {
    console.error('Registration error:', error);
    return res.status(500).json({
      success: false,
      error: 'Registration failed',
      message: error.message
    });
  }
};

/**
 * Login user
 */
const login = async (req, res) => {
  try {
    const { username, password } = req.body;
    
    if (!username || !password) {
      return res.status(400).json({
        success: false,
        error: 'Credentials required',
        message: 'Please provide username and password'
      });
    }
    
    // Find user
    const [users] = await db.query(
      'SELECT id, username, email, password_hash, role, is_active FROM users WHERE username = ? OR email = ?',
      [username, username]
    );
    
    if (users.length === 0) {
      return res.status(401).json({
        success: false,
        error: 'Invalid credentials',
        message: 'Username or password is incorrect'
      });
    }
    
    const user = users[0];
    
    // Check if account is active
    if (!user.is_active) {
      return res.status(403).json({
        success: false,
        error: 'Account inactive',
        message: 'Your account has been deactivated. Please contact support.'
      });
    }
    
    // Verify password
    const isValidPassword = await bcrypt.compare(password, user.password_hash);
    
    if (!isValidPassword) {
      return res.status(401).json({
        success: false,
        error: 'Invalid credentials',
        message: 'Username or password is incorrect'
      });
    }
    
    // Generate tokens
    const accessToken = generateAccessToken({
      id: user.id,
      username: user.username,
      email: user.email,
      role: user.role
    });
    
    const refreshToken = generateRefreshToken({ id: user.id });
    
    // Store refresh token
    await storeRefreshToken(user.id, refreshToken);
    
    console.log(`✅ User logged in: ${user.username} (${user.role})`);
    
    return res.json({
      success: true,
      message: 'Login successful',
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        role: user.role
      },
      accessToken,
      refreshToken
    });
    
  } catch (error) {
    console.error('Login error:', error);
    return res.status(500).json({
      success: false,
      error: 'Login failed',
      message: error.message
    });
  }
};

/**
 * Refresh access token
 */
const refreshAccessToken = async (req, res) => {
  try {
    const { refreshToken } = req.body;
    
    if (!refreshToken) {
      return res.status(400).json({
        success: false,
        error: 'Refresh token required'
      });
    }
    
    // Validate refresh token
    const userId = await validateRefreshToken(refreshToken);
    
    if (!userId) {
      return res.status(403).json({
        success: false,
        error: 'Invalid or expired refresh token',
        message: 'Please login again'
      });
    }
    
    // Get user info
    const [users] = await db.query(
      'SELECT id, username, email, role FROM users WHERE id = ? AND is_active = TRUE',
      [userId]
    );
    
    if (users.length === 0) {
      return res.status(403).json({
        success: false,
        error: 'User not found'
      });
    }
    
    const user = users[0];
    
    // Generate new access token
    const accessToken = generateAccessToken(user);
    
    return res.json({
      success: true,
      accessToken
    });
    
  } catch (error) {
    console.error('Refresh token error:', error);
    return res.status(500).json({
      success: false,
      error: 'Token refresh failed',
      message: error.message
    });
  }
};

/**
 * Logout user
 */
const logout = async (req, res) => {
  try {
    const { refreshToken } = req.body;
    
    if (refreshToken) {
      await revokeRefreshToken(refreshToken);
    }
    
    console.log(`✅ User logged out: ${req.user.username}`);
    
    return res.json({
      success: true,
      message: 'Logged out successfully'
    });
    
  } catch (error) {
    console.error('Logout error:', error);
    return res.status(500).json({
      success: false,
      error: 'Logout failed',
      message: error.message
    });
  }
};

/**
 * Logout from all devices
 */
const logoutAll = async (req, res) => {
  try {
    await revokeAllUserTokens(req.user.id);
    
    console.log(`✅ User logged out from all devices: ${req.user.username}`);
    
    return res.json({
      success: true,
      message: 'Logged out from all devices successfully'
    });
    
  } catch (error) {
    console.error('Logout all error:', error);
    return res.status(500).json({
      success: false,
      error: 'Logout failed',
      message: error.message
    });
  }
};

/**
 * Get current user info
 */
const getCurrentUser = async (req, res) => {
  try {
    const [users] = await db.query(
      'SELECT id, username, email, role, created_at, last_login FROM users WHERE id = ?',
      [req.user.id]
    );
    
    if (users.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'User not found'
      });
    }
    
    return res.json({
      success: true,
      user: users[0]
    });
    
  } catch (error) {
    console.error('Get user error:', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to fetch user info',
      message: error.message
    });
  }
};

module.exports = {
  register,
  login,
  refreshAccessToken,
  logout,
  logoutAll,
  getCurrentUser
};
