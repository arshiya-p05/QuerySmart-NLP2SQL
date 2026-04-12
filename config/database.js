/**
 * Database Connection Module
 * Provides database access using sql.js (SQLite in JavaScript)
 */

const initSqlJs = require('sql.js');
const fs = require('fs');
const path = require('path');

const DB_PATH = path.join(__dirname, '../database/app.db');

let SQL = null;
let dbInstance = null;

/**
 * Initialize sql.js engine
 */
async function initSQL() {
  if (!SQL) {
    SQL = await initSqlJs();
  }
  return SQL;
}

/**
 * Get database instance
 */
async function getDatabase() {
  if (!dbInstance) {
    await initSQL();
    
    if (fs.existsSync(DB_PATH)) {
      const buffer = fs.readFileSync(DB_PATH);
      dbInstance = new SQL.Database(buffer);
    } else {
      throw new Error('Database not initialized. Run: node database/initDatabase.js');
    }
  }
  
  return dbInstance;
}

/**
 * Save database to disk
 */
function saveDatabase() {
  if (dbInstance) {
    const data = dbInstance.export();
    const buffer = Buffer.from(data);
    fs.writeFileSync(DB_PATH, buffer);
  }
}

/**
 * Execute query with parameters (returns array format like mysql2)
 */
async function query(sql, params = []) {
  try {
    const db = await getDatabase();
    
    // For INSERT/UPDATE/DELETE, use run()
    if (sql.trim().toUpperCase().startsWith('INSERT') ||
        sql.trim().toUpperCase().startsWith('UPDATE') ||
        sql.trim().toUpperCase().startsWith('DELETE')) {
      
      db.run(sql, params);
      saveDatabase();
      
      // Return format similar to mysql2
      return [{
        affectedRows: db.getRowsModified(),
        insertId: db.exec("SELECT last_insert_rowid()")[0]?.values[0][0] || 0
      }];
    }
    
    // For SELECT queries
    const stmt = db.prepare(sql);
    stmt.bind(params);
    
    const results = [];
    while (stmt.step()) {
      const row = stmt.getAsObject();
      results.push(row);
    }
    stmt.free();
    
    // Return format similar to mysql2: [rows, fields]
    return [results];
    
  } catch (error) {
    console.error('Database query error:', error);
    throw error;
  }
}

/**
 * Close database connection
 */
function closeDatabase() {
  if (dbInstance) {
    saveDatabase();
    dbInstance.close();
    dbInstance = null;
  }
}

// Auto-save database every 30 seconds
setInterval(() => {
  if (dbInstance) {
    saveDatabase();
  }
}, 30000);

// Save on process exit
process.on('exit', () => {
  closeDatabase();
});

process.on('SIGINT', () => {
  closeDatabase();
  process.exit(0);
});

module.exports = {
  query,
  getDatabase,
  saveDatabase,
  closeDatabase
};
