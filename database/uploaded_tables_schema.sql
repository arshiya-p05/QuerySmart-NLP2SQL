-- ============================================
-- Uploaded Tables Schema
-- Store user-uploaded CSV/Excel data in SQLite
-- ============================================

-- Table to store metadata about uploaded tables
CREATE TABLE IF NOT EXISTS uploaded_table_metadata (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    table_name TEXT NOT NULL UNIQUE,
    original_filename TEXT NOT NULL,
    row_count INTEGER NOT NULL,
    column_count INTEGER NOT NULL,
    columns TEXT NOT NULL, -- JSON array of column names
    schema TEXT NOT NULL, -- JSON object of column types
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- Table to store the actual data from uploaded tables
-- Using JSON to store flexible row data
CREATE TABLE IF NOT EXISTS uploaded_table_data (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    table_name TEXT NOT NULL,
    row_data TEXT NOT NULL, -- JSON object representing one row
    row_index INTEGER NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (table_name) REFERENCES uploaded_table_metadata(table_name) ON DELETE CASCADE
);

-- Indexes for better query performance
CREATE INDEX IF NOT EXISTS idx_table_name ON uploaded_table_data(table_name);
CREATE INDEX IF NOT EXISTS idx_user_id ON uploaded_table_metadata(user_id);
CREATE INDEX IF NOT EXISTS idx_row_index ON uploaded_table_data(table_name, row_index);
