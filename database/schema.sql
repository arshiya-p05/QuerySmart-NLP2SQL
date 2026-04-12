-- ============================================
-- NLP-to-SQL Authentication & RBAC Schema
-- ============================================

-- 1. Users Table
CREATE TABLE users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    username VARCHAR(50) UNIQUE NOT NULL,
    email VARCHAR(100) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    role ENUM('admin', 'user') DEFAULT 'user',
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    last_login TIMESTAMP NULL,
    INDEX idx_username (username),
    INDEX idx_email (email),
    INDEX idx_role (role)
);

-- 2. Query Logs Table
CREATE TABLE query_logs (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    username VARCHAR(50) NOT NULL,
    role ENUM('admin', 'user') NOT NULL,
    natural_language_query TEXT NOT NULL,
    generated_sql TEXT NOT NULL,
    query_type ENUM('SELECT', 'INSERT', 'UPDATE', 'DELETE', 'OTHER') NOT NULL,
    execution_status ENUM('executed', 'blocked', 'error') NOT NULL,
    execution_result TEXT NULL,
    error_message TEXT NULL,
    execution_time_ms INT NULL,
    ip_address VARCHAR(45) NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    INDEX idx_user_id (user_id),
    INDEX idx_query_type (query_type),
    INDEX idx_execution_status (execution_status),
    INDEX idx_created_at (created_at)
);

-- 3. Refresh Tokens Table (for JWT refresh)
CREATE TABLE refresh_tokens (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    token VARCHAR(500) UNIQUE NOT NULL,
    expires_at TIMESTAMP NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    INDEX idx_token (token),
    INDEX idx_user_id (user_id)
);

-- 4. Admin Activity Log (audit trail)
CREATE TABLE admin_activity_log (
    id INT AUTO_INCREMENT PRIMARY KEY,
    admin_id INT NOT NULL,
    action_type ENUM('INSERT', 'UPDATE', 'DELETE', 'GRANT_ADMIN', 'REVOKE_ADMIN') NOT NULL,
    target_table VARCHAR(100) NULL,
    affected_rows INT NULL,
    sql_query TEXT NOT NULL,
    ip_address VARCHAR(45) NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (admin_id) REFERENCES users(id) ON DELETE CASCADE,
    INDEX idx_admin_id (admin_id),
    INDEX idx_action_type (action_type),
    INDEX idx_created_at (created_at)
);

-- ============================================
-- Insert Default Admin User
-- Password: Admin@123 (hashed with bcrypt)
-- ============================================
INSERT INTO users (username, email, password_hash, role) VALUES 
('admin', 'admin@example.com', '$2b$10$YourHashedPasswordHere', 'admin');

-- ============================================
-- Sample Data Tables (for NLP-SQL queries)
-- ============================================

-- Employees Table
CREATE TABLE employees (
    emp_id INT AUTO_INCREMENT PRIMARY KEY,
    emp_name VARCHAR(100) NOT NULL,
    salary DECIMAL(10, 2) NOT NULL,
    dept_id INT NOT NULL,
    hire_date DATE NOT NULL,
    email VARCHAR(100) UNIQUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_dept_id (dept_id),
    INDEX idx_salary (salary)
);

-- Departments Table
CREATE TABLE departments (
    dept_id INT AUTO_INCREMENT PRIMARY KEY,
    dept_name VARCHAR(100) NOT NULL,
    location VARCHAR(100),
    budget DECIMAL(12, 2),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Sample Data
INSERT INTO departments (dept_id, dept_name, location, budget) VALUES
(1, 'IT', 'New York', 500000.00),
(2, 'HR', 'Chicago', 200000.00),
(3, 'Finance', 'Boston', 300000.00);

INSERT INTO employees (emp_name, salary, dept_id, hire_date, email) VALUES
('Rahul Kumar', 60000.00, 1, '2020-01-15', 'rahul@company.com'),
('Anjali Sharma', 55000.00, 2, '2019-06-20', 'anjali@company.com'),
('Priya Singh', 70000.00, 1, '2021-03-10', 'priya@company.com'),
('Amit Patel', 45000.00, 3, '2022-08-05', 'amit@company.com'),
('Neha Gupta', 80000.00, 1, '2018-11-30', 'neha@company.com');

-- ============================================
-- Views for Analytics
-- ============================================

-- User Query Statistics
CREATE VIEW user_query_stats AS
SELECT 
    u.username,
    u.role,
    COUNT(ql.id) as total_queries,
    SUM(CASE WHEN ql.query_type = 'SELECT' THEN 1 ELSE 0 END) as select_queries,
    SUM(CASE WHEN ql.query_type = 'INSERT' THEN 1 ELSE 0 END) as insert_queries,
    SUM(CASE WHEN ql.query_type = 'UPDATE' THEN 1 ELSE 0 END) as update_queries,
    SUM(CASE WHEN ql.query_type = 'DELETE' THEN 1 ELSE 0 END) as delete_queries,
    SUM(CASE WHEN ql.execution_status = 'blocked' THEN 1 ELSE 0 END) as blocked_queries,
    AVG(ql.execution_time_ms) as avg_execution_time
FROM users u
LEFT JOIN query_logs ql ON u.id = ql.user_id
GROUP BY u.id, u.username, u.role;

-- ============================================
-- Stored Procedures
-- ============================================

-- Procedure to clean old logs (run monthly)
DELIMITER //
CREATE PROCEDURE clean_old_logs(IN days_to_keep INT)
BEGIN
    DELETE FROM query_logs 
    WHERE created_at < DATE_SUB(NOW(), INTERVAL days_to_keep DAY);
    
    DELETE FROM refresh_tokens 
    WHERE expires_at < NOW();
END //
DELIMITER ;

-- ============================================
-- Triggers
-- ============================================

-- Update last_login on successful authentication
DELIMITER //
CREATE TRIGGER update_last_login
AFTER INSERT ON refresh_tokens
FOR EACH ROW
BEGIN
    UPDATE users 
    SET last_login = NOW() 
    WHERE id = NEW.user_id;
END //
DELIMITER ;
