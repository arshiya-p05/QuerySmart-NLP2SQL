/**
 * Database Initialization Script
 * Creates SQLite database with RBAC tables using sql.js
 */

const initSqlJs = require('sql.js');
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');

const DB_PATH = path.join(__dirname, 'app.db');

async function initializeDatabase() {
  try {
    console.log('🔧 Initializing SQLite database with sql.js...');
    
    const SQL = await initSqlJs();
    let db;
    
    // Check if database file exists
    if (fs.existsSync(DB_PATH)) {
      console.log('📂 Loading existing database...');
      const buffer = fs.readFileSync(DB_PATH);
      db = new SQL.Database(buffer);
    } else {
      console.log('🆕 Creating new database...');
      db = new SQL.Database();
    }
    
    // Create tables
    console.log('📋 Creating tables...');
    
    // Users table
    db.run(`
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT UNIQUE NOT NULL,
        email TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'user',
        is_active INTEGER DEFAULT 1,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        last_login DATETIME
      )
    `);
    
    // Query logs table
    db.run(`
      CREATE TABLE IF NOT EXISTS query_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        username TEXT NOT NULL,
        role TEXT NOT NULL,
        natural_language_query TEXT NOT NULL,
        generated_sql TEXT,
        query_type TEXT,
        execution_status TEXT NOT NULL,
        execution_result TEXT,
        execution_time_ms INTEGER,
        error_message TEXT,
        ip_address TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id)
      )
    `);
    
    // Refresh tokens table
    db.run(`
      CREATE TABLE IF NOT EXISTS refresh_tokens (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        token TEXT UNIQUE NOT NULL,
        expires_at DATETIME NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id)
      )
    `);
    
    // Admin activity log table
    db.run(`
      CREATE TABLE IF NOT EXISTS admin_activity_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        admin_id INTEGER NOT NULL,
        action_type TEXT NOT NULL,
        sql_query TEXT,
        affected_rows INTEGER,
        ip_address TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (admin_id) REFERENCES users(id)
      )
    `);
    
    // Uploaded table metadata
    db.run(`
      CREATE TABLE IF NOT EXISTS uploaded_table_metadata (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        table_name TEXT NOT NULL UNIQUE,
        original_filename TEXT NOT NULL,
        row_count INTEGER NOT NULL,
        column_count INTEGER NOT NULL,
        columns TEXT NOT NULL,
        schema TEXT NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id)
      )
    `);
    
    // Uploaded table data
    db.run(`
      CREATE TABLE IF NOT EXISTS uploaded_table_data (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        table_name TEXT NOT NULL,
        row_data TEXT NOT NULL,
        row_index INTEGER NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (table_name) REFERENCES uploaded_table_metadata(table_name) ON DELETE CASCADE
      )
    `);
    
    // Create indexes
    db.run(`CREATE INDEX IF NOT EXISTS idx_table_name ON uploaded_table_data(table_name)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_user_uploaded_tables ON uploaded_table_metadata(user_id)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_row_index ON uploaded_table_data(table_name, row_index)`);
    
    console.log('✅ Tables created successfully');
    
    // Check if admin user exists
    const adminCheck = db.exec("SELECT COUNT(*) as count FROM users WHERE role = 'admin'");
    const adminCount = adminCheck[0]?.values[0][0] || 0;
    
    if (adminCount === 0) {
      console.log('👤 Creating default admin user...');
      const adminPassword = await bcrypt.hash('Admin@123', 10);
      
      db.run(
        `INSERT INTO users (username, email, password_hash, role) VALUES (?, ?, ?, ?)`,
        ['admin', 'admin@example.com', adminPassword, 'admin']
      );
      
      console.log('✅ Admin user created:');
      console.log('   Username: admin');
      console.log('   Password: Admin@123');
      console.log('   ⚠️  CHANGE THIS PASSWORD IMMEDIATELY!');
    }
    
    // Migrate existing JSON users if they exist
    const USERS_FILE = path.join(__dirname, '../data/users.json');
    if (fs.existsSync(USERS_FILE)) {
      console.log('📦 Migrating existing users from JSON...');
      const usersData = JSON.parse(fs.readFileSync(USERS_FILE, 'utf8'));
      
      for (const user of usersData) {
        try {
          // Check if user already exists
          const existing = db.exec(`SELECT id FROM users WHERE username = '${user.username}'`);
          if (existing.length === 0) {
            db.run(
              `INSERT INTO users (username, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)`,
              [
                user.username,
                user.email || `${user.username}@example.com`,
                user.password,
                'user',
                user.createdAt || new Date().toISOString()
              ]
            );
            console.log(`   ✓ Migrated user: ${user.username}`);
          }
        } catch (err) {
          console.log(`   ⚠️  Skipped user ${user.username}: ${err.message}`);
        }
      }
    }
    
    // Save database to file
    const data = db.export();
    const buffer = Buffer.from(data);
    fs.writeFileSync(DB_PATH, buffer);
    
    console.log('💾 Database saved to:', DB_PATH);
    console.log('✅ Database initialization complete!');
    
    db.close();
    return true;
    
  } catch (error) {
    console.error('❌ Database initialization failed:', error);
    throw error;
  }
}

// Run if called directly
if (require.main === module) {
  initializeDatabase()
    .then(() => process.exit(0))
    .catch(err => {
      console.error(err);
      process.exit(1);
    });
}

module.exports = { initializeDatabase, DB_PATH };
