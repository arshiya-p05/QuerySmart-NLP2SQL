const express = require('express');
const cors = require('cors');
const axios = require('axios');
const multer = require('multer');
const Papa = require('papaparse');
const XLSX = require('xlsx');
const fs = require('fs');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const path = require('path');
require('dotenv').config();

const app = express();
const PORT = 3001;

app.use(cors());
app.use(express.json());

// Configure multer for file uploads
const upload = multer({ dest: 'uploads/' });

// JWT Secret Key
const JWT_SECRET = process.env.JWT_SECRET || 'your-secret-key-change-in-production';

// Create data directory for persistence
const DATA_DIR = path.join(__dirname, 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

// File paths for persistent storage
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const TABLES_FILE = path.join(DATA_DIR, 'tables.json');
const HISTORY_FILE = path.join(DATA_DIR, 'history.json');

// Helper functions for data persistence
function loadData(filePath, defaultValue) {
  try {
    if (fs.existsSync(filePath)) {
      const data = fs.readFileSync(filePath, 'utf8');
      return JSON.parse(data);
    }
  } catch (error) {
    console.error(`❌ Error loading ${filePath}:`, error.message);
  }
  return defaultValue;
}

function saveData(filePath, data) {
  try {
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
  } catch (error) {
    console.error(`❌ Error saving ${filePath}:`, error.message);
  }
}

// Load persistent data on startup
let users = loadData(USERS_FILE, []);
let queryHistory = loadData(HISTORY_FILE, {});
let uploadedTables = loadData(TABLES_FILE, {});
let userUploadedTables = {}; // { userId: { tableName: data } }

// Add admin user if it doesn't exist
if (!users.find(u => u.username === 'admin')) {
  const adminPassword = bcrypt.hashSync('Admin@123', 10);
  users.push({
    id: users.length + 1,
    username: 'admin',
    password: adminPassword,
    role: 'admin',
    createdAt: new Date().toISOString()
  });
  saveData(USERS_FILE, users);
  console.log('👑 Admin user created: admin / Admin@123');
}

console.log(`📂 Loaded ${users.length} users from disk`);
console.log(`📂 Loaded ${Object.keys(uploadedTables).length} tables from disk`);
console.log(`📂 Loaded history for ${Object.keys(queryHistory).length} users from disk`);


// Middleware to verify JWT token
const authenticateToken = (req, res, next) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ error: 'Access token required' });
  }

  jwt.verify(token, JWT_SECRET, (err, user) => {
    if (err) {
      return res.status(403).json({ error: 'Invalid or expired token' });
    }
    req.user = user;
    next();
  });
};

// Helper function to detect query type
const detectQueryType = (sql) => {
  const sqlLower = sql.toLowerCase().trim();
  
  if (sqlLower.startsWith('select')) return 'SELECT';
  if (sqlLower.startsWith('insert')) return 'INSERT';
  if (sqlLower.startsWith('update')) return 'UPDATE';
  if (sqlLower.startsWith('delete')) return 'DELETE';
  if (sqlLower.startsWith('drop')) return 'DROP';
  if (sqlLower.startsWith('alter')) return 'ALTER';
  if (sqlLower.startsWith('create')) return 'CREATE';
  
  return 'OTHER';
};

// Helper function to check if user has permission
const hasPermission = (role, queryType) => {
  const permissions = {
    admin: ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'CREATE', 'ALTER'],
    user: ['SELECT']
  };
  
  return permissions[role]?.includes(queryType) || false;
};

// Register endpoint
app.post('/api/register', async (req, res) => {
  try {
    const { username, password } = req.body;

    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password are required' });
    }

    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters' });
    }

    // Check if user already exists
    const existingUser = users.find(u => u.username === username);
    if (existingUser) {
      return res.status(400).json({ error: 'Username already exists' });
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(password, 10);

    // Create new user with role
    const newUser = {
      id: users.length + 1,
      username,
      password: hashedPassword,
      role: 'user', // Default role
      createdAt: new Date().toISOString()
    };

    users.push(newUser);
    queryHistory[newUser.id] = [];
    userUploadedTables[newUser.id] = {};
    
    // Save to disk
    saveData(USERS_FILE, users);
    saveData(HISTORY_FILE, queryHistory);

    // Generate JWT token with role
    const token = jwt.sign(
      { id: newUser.id, username: newUser.username, role: newUser.role },
      JWT_SECRET,
      { expiresIn: '24h' }
    );

    res.json({
      message: 'User registered successfully',
      token,
      user: { id: newUser.id, username: newUser.username, role: newUser.role }
    });
  } catch (error) {
    console.error('Registration error:', error);
    res.status(500).json({ error: 'Registration failed' });
  }
});

// Login endpoint
app.post('/api/login', async (req, res) => {
  try {
    const { username, password } = req.body;

    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password are required' });
    }

    // Find user
    const user = users.find(u => u.username === username);
    if (!user) {
      return res.status(401).json({ error: 'Invalid username or password' });
    }

    // Verify password
    const isValidPassword = await bcrypt.compare(password, user.password);
    if (!isValidPassword) {
      return res.status(401).json({ error: 'Invalid username or password' });
    }

    // Ensure user has a role (for backward compatibility)
    if (!user.role) {
      user.role = 'user';
      saveData(USERS_FILE, users);
    }

    // Generate JWT token with role
    const token = jwt.sign(
      { id: user.id, username: user.username, role: user.role },
      JWT_SECRET,
      { expiresIn: '24h' }
    );

    console.log(`✅ User logged in: ${user.username} (${user.role})`);

    res.json({
      message: 'Login successful',
      token,
      user: { id: user.id, username: user.username, role: user.role }
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Login failed' });
  }
});

// Get query history for authenticated user
app.get('/api/history', authenticateToken, (req, res) => {
  try {
    const userId = req.user.id;
    const history = queryHistory[userId] || [];
    res.json({ history });
  } catch (error) {
    console.error('Error fetching history:', error);
    res.status(500).json({ error: 'Failed to fetch history' });
  }
});

// Clear query history for authenticated user
app.delete('/api/history', authenticateToken, (req, res) => {
  try {
    const userId = req.user.id;
    queryHistory[userId] = [];
    res.json({ message: 'History cleared successfully' });
  } catch (error) {
    console.error('Error clearing history:', error);
    res.status(500).json({ error: 'Failed to clear history' });
  }
});

// File upload endpoint (supports multiple tables)
app.post('/api/upload', upload.single('file'), (req, res) => {
  try {
    const file = req.file;
    if (!file) {
      return res.status(400).json({ error: 'No file uploaded' });
    }

    const filePath = file.path;
    const fileExt = file.originalname.split('.').pop().toLowerCase();
    
    let data = [];
    
    // Parse CSV
    if (fileExt === 'csv') {
      const fileContent = fs.readFileSync(filePath, 'utf8');
      const parsed = Papa.parse(fileContent, { header: true, skipEmptyLines: true });
      data = parsed.data;
    }
    // Parse Excel
    else if (fileExt === 'xlsx' || fileExt === 'xls') {
      const workbook = XLSX.readFile(filePath);
      const sheetName = workbook.SheetNames[0];
      data = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { raw: false, dateNF: 'dd-mm-yyyy' });
    }
    else {
      fs.unlinkSync(filePath);
      return res.status(400).json({ error: 'Unsupported file format. Please upload CSV or Excel files.' });
    }

    // Clean up uploaded file
    fs.unlinkSync(filePath);

    if (data.length === 0) {
      return res.status(400).json({ error: 'File is empty or could not be parsed' });
    }

    // Infer schema and convert Excel date serials
    const columns = Object.keys(data[0]);
    const schema = {};
    
    columns.forEach(col => {
      const sampleValues = data.slice(0, 10).map(row => row[col]).filter(val => val !== '' && val !== null);
      
      const isDateColumn = col.toLowerCase().includes('date');
      
      if (isDateColumn) {
        schema[col] = 'date';
        data = data.map(row => {
          const val = row[col];
          if (val && !isNaN(val) && Number(val) > 40000 && Number(val) < 50000) {
            const excelEpoch = new Date(1900, 0, 1);
            const date = new Date(excelEpoch.getTime() + (Number(val) - 2) * 24 * 60 * 60 * 1000);
            row[col] = date.toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' }).replace(/\//g, '-');
          }
          return row;
        });
      } else {
        const allNumbers = sampleValues.every(val => !isNaN(val) && val !== '');
        schema[col] = allNumbers ? 'number' : 'string';
      }
    });

    const tableName = file.originalname.split('.')[0].replace(/[^a-zA-Z0-9]/g, '_');

    // Store table data
    uploadedTables[tableName] = {
      tableName,
      columns,
      rows: data,
      schema
    };

    console.log('✅ File uploaded:', file.originalname);
    console.log('📊 Table:', tableName);
    console.log('📊 Rows:', data.length);
    console.log('📋 Columns:', columns);
    console.log('🔍 Schema:', schema);

    // Detect relationships with other tables
    const relationships = detectRelationships(tableName);
    
    // Save tables to disk
    saveData(TABLES_FILE, uploadedTables);

    res.json({
      success: true,
      tableName,
      rowCount: data.length,
      columns,
      schema,
      preview: data.slice(0, 5),
      allTables: Object.keys(uploadedTables),
      relationships
    });
  } catch (error) {
    console.error('❌ Upload error:', error);
    res.status(500).json({ error: 'Failed to process file' });
  }
});

// Detect relationships between tables based on common column names
function detectRelationships(newTableName) {
  const relationships = [];
  const newTable = uploadedTables[newTableName];
  
  Object.keys(uploadedTables).forEach(tableName => {
    if (tableName !== newTableName) {
      const table = uploadedTables[tableName];
      const commonColumns = newTable.columns.filter(col => table.columns.includes(col));
      
      if (commonColumns.length > 0) {
        relationships.push({
          table1: newTableName,
          table2: tableName,
          commonColumns
        });
      }
    }
  });
  
  return relationships;
}

// Get all uploaded tables info
app.get('/api/tables', (req, res) => {
  const tables = Object.keys(uploadedTables).map(name => ({
    tableName: name,
    rowCount: uploadedTables[name].rows.length,
    columns: uploadedTables[name].columns,
    schema: uploadedTables[name].schema
  }));
  
  res.json({ tables });
});

// Get specific table data
app.get('/api/table/:tableName', (req, res) => {
  const { tableName } = req.params;
  
  if (!uploadedTables[tableName]) {
    return res.status(404).json({ error: 'Table not found' });
  }
  
  const table = uploadedTables[tableName];
  res.json({
    tableName: table.tableName,
    columns: table.columns,
    rows: table.rows,
    rowCount: table.rows.length,
    schema: table.schema
  });
});

// Get schema for all uploaded tables
app.get('/api/schema', (req, res) => {
  const schema = {};
  Object.keys(uploadedTables).forEach(tableName => {
    schema[tableName] = {
      columns: uploadedTables[tableName].columns,
      schema: uploadedTables[tableName].schema
    };
  });
  res.json({ schema });
});

// Clear all uploaded tables
app.post('/api/clear-tables', (req, res) => {
  uploadedTables = {};
  saveData(TABLES_FILE, uploadedTables);
  console.log('🗑️ All tables cleared');
  res.json({ success: true });
});

// Query endpoint for uploaded data (supports multiple tables and JOINs)
app.post('/api/query-uploaded', authenticateToken, async (req, res) => {
  const { question } = req.body;
  const userId = req.user.id;
  
  if (Object.keys(uploadedTables).length === 0) {
    return res.status(400).json({ error: 'No data uploaded. Please upload a file first.' });
  }

  // Simple fallback SQL generator for common queries
  const generateSimpleSQL = (question, tables) => {
    const q = question.toLowerCase();
    const tableNames = Object.keys(tables);
    const firstTable = tableNames[0];
    
    // Show all / list all
    if (q.includes('show all') || q.includes('list all') || q.includes('all')) {
      const tableMatch = tableNames.find(t => q.includes(t.toLowerCase()));
      if (tableMatch) {
        return `SELECT * FROM ${tableMatch}`;
      }
      return `SELECT * FROM ${firstTable}`;
    }
    
    // Count
    if (q.includes('count') || q.includes('how many')) {
      const tableMatch = tableNames.find(t => q.includes(t.toLowerCase()));
      if (tableMatch) {
        return `SELECT COUNT(*) AS count FROM ${tableMatch}`;
      }
      return `SELECT COUNT(*) AS count FROM ${firstTable}`;
    }
    
    // Average
    if (q.includes('average') || q.includes('avg')) {
      const tableMatch = tableNames.find(t => q.includes(t.toLowerCase()));
      const table = tables[tableMatch || firstTable];
      // Find numeric column
      const numericCol = table.columns.find(col => 
        col.toLowerCase().includes('price') || 
        col.toLowerCase().includes('cost') ||
        col.toLowerCase().includes('amount') ||
        col.toLowerCase().includes('quantity')
      );
      if (numericCol) {
        return `SELECT AVG(\`${numericCol}\`) AS average FROM ${tableMatch || firstTable}`;
      }
    }
    
    // Default: show all from first table
    return `SELECT * FROM ${firstTable}`;
  };

  const apiKey = process.env.GROQ_API_KEY;

  // Build schema description for all tables
  let schemaDescription = '';
  Object.keys(uploadedTables).forEach(tableName => {
    const table = uploadedTables[tableName];
    schemaDescription += `\nTable: ${tableName}\n`;
    schemaDescription += table.columns.map(col => 
      `- ${col} (${table.schema[col]})`
    ).join('\n');
    schemaDescription += '\n';
  });

  // Detect relationships
  const allRelationships = [];
  const tableNames = Object.keys(uploadedTables);
  for (let i = 0; i < tableNames.length; i++) {
    for (let j = i + 1; j < tableNames.length; j++) {
      const table1 = uploadedTables[tableNames[i]];
      const table2 = uploadedTables[tableNames[j]];
      const commonColumns = table1.columns.filter(col => table2.columns.includes(col));
      
      if (commonColumns.length > 0) {
        allRelationships.push({
          table1: tableNames[i],
          table2: tableNames[j],
          joinColumns: commonColumns
        });
      }
    }
  }

  let relationshipDescription = '';
  if (allRelationships.length > 0) {
    relationshipDescription = '\n\nDetected Relationships (for JOINs):\n';
    allRelationships.forEach(rel => {
      relationshipDescription += `- ${rel.table1} and ${rel.table2} can be joined on: ${rel.joinColumns.join(', ')}\n`;
    });
  }

  const prompt = `You are a database query executor and SQL expert. Your job is to generate ACCURATE SQL queries that produce CORRECT results.

CRITICAL RULES FOR ACCURACY:
1. Generate a NEW SQL query based ONLY on the current question
2. The query MUST be executable and return CORRECT results
3. Pay EXTREME attention to comparison operators - THIS IS THE MOST COMMON ERROR:
   
   COMPARISON OPERATOR RULES (READ CAREFULLY):
   - "greater than" or "more than" → use > (EXCLUDES the value)
   - "less than" or "fewer than" → use < (EXCLUDES the value)
   - "at least" or "greater than or equal" or "minimum" → use >= (INCLUDES the value)
   - "at most" or "less than or equal" or "maximum" → use <= (INCLUDES the value)
   - "equal to" or "is" or "exactly" → use =
   - "not equal" → use !=

4. VERIFY YOUR LOGIC: 
   - If query asks for "Hand-In-Stock < 30", results should be 29, 28, 27... NOT 30, 31, 32
   - If query asks for "Units Sold > 10", results should be 11, 12, 13... NOT 10, 9, 8
   - If query asks for "Price >= 100", results should be 100, 101, 102... (includes 100)

EXAMPLES OF CORRECT VS WRONG:
✓ CORRECT: "products with stock less than 30" → WHERE \`Hand-In-Stock\` < 30
✗ WRONG: "products with stock less than 30" → WHERE \`Hand-In-Stock\` > 30 (OPPOSITE!)

✓ CORRECT: "units sold greater than 10" → WHERE \`Number of Units Sold\` > 10
✗ WRONG: "units sold greater than 10" → WHERE \`Number of Units Sold\` < 10 (OPPOSITE!)

✓ CORRECT: "at least 5 units" → WHERE units >= 5 (includes 5)
✗ WRONG: "at least 5 units" → WHERE units > 5 (excludes 5)

COLUMN SELECTION RULES (CRITICAL):
- When selecting multiple columns, list ALL columns you want in the output
- The system will display ALL columns you select in the SQL query
- If you SELECT col1, col2, col3 → the output table will show col1, col2, col3
- NEVER assume columns will be dropped - all selected columns appear in results
- If the question asks for specific columns, SELECT only those columns
- If the question asks for "all" or doesn't specify, use SELECT *

SQL GENERATION RULES:
- For ADMIN users: Generate INSERT, UPDATE, DELETE, or SELECT queries as needed
- For REGULAR users: ONLY generate SELECT queries
- Use JOINs when the question involves multiple tables
- Use proper aggregation with GROUP BY when needed
- Use HAVING clause to filter grouped results
- Use ORDER BY for sorting requests (ASC for ascending, DESC for descending)
- Use LIMIT for "top N" requests
- Always use column names exactly as they appear in the schema (with line breaks if present)
- Subqueries are supported in WHERE clauses with aggregate functions (MAX, MIN, AVG, SUM, COUNT)
- For aggregate functions, ALWAYS include an AS alias (e.g., AS average_price, AS total_count)

INSERT QUERY RULES (ADMIN ONLY):
- When user says "insert", "add", "create a row", generate INSERT query
- Syntax: INSERT INTO table_name (col1, col2) VALUES (val1, val2)
- Use actual column names from schema
- Wrap string values in single quotes
- Numbers don't need quotes
- Example: INSERT INTO employees (emp_name, salary) VALUES ('John', 50000)

UPDATE QUERY RULES (ADMIN ONLY):
- When user says "update", "change", "modify", generate UPDATE query
- Syntax: UPDATE table_name SET col1=val1 WHERE condition
- Always include WHERE clause to avoid updating all rows
- Example: UPDATE employees SET salary=60000 WHERE emp_name='John'

DELETE QUERY RULES (ADMIN ONLY):
- When user says "delete", "remove", generate DELETE query
- Syntax: DELETE FROM table_name WHERE condition
- Always include WHERE clause to avoid deleting all rows
- Example: DELETE FROM employees WHERE emp_name='John'

AGGREGATE FUNCTION RULES:
- ALWAYS use AS to provide a meaningful alias
- Examples:
  * AVG(price) AS average_price
  * SUM(quantity) AS total_quantity
  * COUNT(*) AS product_count
  * MAX(price) AS highest_price
  * MIN(stock) AS lowest_stock

Database Schema:
${schemaDescription}
${relationshipDescription}

Available tables: ${Object.keys(uploadedTables).join(', ')}

EXAMPLES OF CORRECT QUERIES:
SELECT QUERIES:
- "average cost price" → SELECT AVG(\`Cost Price Per Unit (USD)\`) AS average_cost_price FROM pdts
- "products with more than 10 units sold" → SELECT * FROM products WHERE \`Number of Units Sold\` > 10
- "products with stock less than 30" → SELECT * FROM products WHERE \`Hand-In-Stock\` < 30
- "product names and prices" → SELECT \`Product Name\`, \`Cost Price Per Unit (USD)\` FROM products JOIN pdts ON products.\`Product ID\` = pdts.\`Product ID\`
- "top 5 expensive products" → SELECT * FROM products ORDER BY price DESC LIMIT 5
- "maximum cost price per unit" → SELECT MAX(\`Cost Price Per Unit (USD)\`) AS max_cost_price FROM pdts

INSERT QUERIES (ADMIN ONLY):
- "insert a row to employees with name John and salary 50000" → INSERT INTO employees (emp_name, salary) VALUES ('John', 50000)
- "add a new employee named Sarah with salary 60000" → INSERT INTO employees (emp_name, salary) VALUES ('Sarah', 60000)
- "create a row in products with name Widget and price 25.99" → INSERT INTO products (product_name, price) VALUES ('Widget', 25.99)

UPDATE QUERIES (ADMIN ONLY):
- "update salary to 70000 for employee John" → UPDATE employees SET salary=70000 WHERE emp_name='John'
- "change price to 30 for product Widget" → UPDATE products SET price=30 WHERE product_name='Widget'

DELETE QUERIES (ADMIN ONLY):
- "delete employee named John" → DELETE FROM employees WHERE emp_name='John'
- "remove products with price less than 10" → DELETE FROM products WHERE price < 10

OUTPUT FORMAT:
The system will execute your SQL query and display ALL selected columns in a table.
- If you SELECT 3 columns → output shows 3 columns
- If you SELECT * → output shows all columns from the table
- Never worry about columns being dropped - they will all appear

Return output in this exact format:
SQL:
<generated SQL query that can be executed immediately>

Explanation:
<step-by-step explanation of what the query does and what results it returns>

User Question: ${question}`;

  try {
    console.log('📡 Calling Groq API for uploaded data...');
    const response = await axios.post(
      'https://api.groq.com/openai/v1/chat/completions',
      {
        model: 'llama-3.3-70b-versatile',
        messages: [
          {
            role: 'system',
            content: 'You are a senior data analyst and SQL expert. Generate valid SQL queries (SELECT, INSERT, UPDATE, DELETE) based on the given schema and user intent. Always provide SQL and explanation in the specified format. Use JOINs when querying multiple tables.'
          },
          {
            role: 'user',
            content: prompt
          }
        ],
        temperature: 0.2,
        max_tokens: 400
      },
      {
        headers: {
          'Authorization': `Bearer ${apiKey}`,
          'Content-Type': 'application/json'
        }
      }
    );

    let content = response.data.choices[0].message.content.trim();
    
    if (content.includes('ERROR:')) {
      return res.json({ error: content });
    }
    
    // Extract SQL and Explanation
    const sqlMatch = content.match(/SQL:\s*([\s\S]*?)(?=Explanation:|$)/i);
    const explMatch = content.match(/Explanation:\s*([\s\S]*?)$/i);
    
    let sql = sqlMatch ? sqlMatch[1].trim().replace(/```sql/g, '').replace(/```/g, '').trim().replace(/;$/, '') : '';
    // Clean up line breaks and extra spaces in SQL
    sql = sql.replace(/\n/g, ' ').replace(/\s+/g, ' ').trim();
    const explanation = explMatch ? explMatch[1].trim() : '';

    console.log('✅ Generated SQL:', sql);
    
    // RBAC: Check if user has permission to execute this query type
    const queryType = detectQueryType(sql);
    const userRole = req.user.role || 'user';
    const allowed = hasPermission(userRole, queryType);
    
    console.log(`🔐 RBAC Check: ${req.user.username} (${userRole}) trying ${queryType} - ${allowed ? 'ALLOWED' : 'BLOCKED'}`);
    
    // Save to history
    if (!queryHistory[userId]) {
      queryHistory[userId] = [];
    }
    queryHistory[userId].push({
      question,
      sql,
      explanation,
      queryType,
      allowed,
      timestamp: new Date().toISOString(),
      type: 'uploaded'
    });
    
    // Save history to disk
    saveData(HISTORY_FILE, queryHistory);
    
    // If not allowed, return blocked response with SQL for learning
    if (!allowed) {
      return res.json({ 
        sql, 
        explanation,
        blocked: true,
        queryType,
        message: `This operation requires admin privileges. ${queryType} queries are not allowed for regular users.`,
        note: 'The SQL query has been generated for learning purposes only. It was not executed.'
      });
    }
    
    res.json({ sql, explanation });
  } catch (error) {
    console.error('❌ Groq API Error:', error.response?.data || error.message);
    
    // Provide more specific error messages
    let errorMessage = 'Failed to generate SQL';
    
    if (error.code === 'ENOTFOUND' || error.message.includes('ENOTFOUND')) {
      errorMessage = 'Network error: Unable to connect to AI service. Please check your internet connection and try again.';
    } else if (error.response?.status === 401) {
      errorMessage = 'API authentication failed. Please check your API key.';
    } else if (error.response?.status === 429) {
      errorMessage = 'API rate limit exceeded. Please try again in a moment.';
    } else if (error.message) {
      errorMessage = `Error: ${error.message}`;
    }
    
    res.status(500).json({ error: errorMessage });
  }
});

// Execute query on uploaded data (supports JOINs across multiple tables) - WITH RBAC
app.post('/api/execute-uploaded', authenticateToken, (req, res) => {
  const { sql } = req.body;
  const userId = req.user.id;
  const userRole = req.user.role || 'user';
  
  if (Object.keys(uploadedTables).length === 0) {
    return res.status(400).json({ error: 'No data uploaded' });
  }

  try {
    console.log('🔍 Executing SQL:', sql);
    
    // Detect query type and check permissions
    const queryType = detectQueryType(sql);
    const allowed = hasPermission(userRole, queryType);
    
    console.log(`🔐 RBAC Check: ${req.user.username} (${userRole}) trying ${queryType} - ${allowed ? 'ALLOWED' : 'BLOCKED'}`);
    
    // Save to history
    if (!queryHistory[userId]) {
      queryHistory[userId] = [];
    }
    queryHistory[userId].push({
      sql,
      queryType,
      allowed,
      timestamp: new Date().toISOString(),
      type: 'uploaded-execute'
    });
    saveData(HISTORY_FILE, queryHistory);
    
    // If not allowed, return blocked response
    if (!allowed) {
      return res.json({ 
        blocked: true,
        queryType,
        message: `This operation requires admin privileges. ${queryType} queries are not allowed for regular users.`,
        note: 'The SQL query was not executed.'
      });
    }
    
    // Execute based on query type
    let result;
    
    if (queryType === 'SELECT') {
      // Execute SQL with JOIN support
      result = executeSQLWithJoins(sql, uploadedTables);
      console.log('✅ Query result count:', result.length);
      if (result.length > 0) {
        console.log('📄 First result:', result[0]);
      }
      res.json({ data: result, columns: result.length > 0 ? Object.keys(result[0]) : [] });
      
    } else if (queryType === 'INSERT') {
      // Execute INSERT
      result = executeInsert(sql, uploadedTables);
      saveData(TABLES_FILE, uploadedTables); // Save changes to disk
      res.json({ 
        success: true, 
        message: `Inserted ${result.rowsAffected} row(s)`,
        rowsAffected: result.rowsAffected
      });
      
    } else if (queryType === 'DELETE') {
      // Execute DELETE
      result = executeDelete(sql, uploadedTables);
      saveData(TABLES_FILE, uploadedTables); // Save changes to disk
      res.json({ 
        success: true, 
        message: `Deleted ${result.rowsAffected} row(s)`,
        rowsAffected: result.rowsAffected
      });
      
    } else if (queryType === 'UPDATE') {
      // Execute UPDATE
      result = executeUpdate(sql, uploadedTables);
      saveData(TABLES_FILE, uploadedTables); // Save changes to disk
      res.json({ 
        success: true, 
        message: `Updated ${result.rowsAffected} row(s)`,
        rowsAffected: result.rowsAffected
      });
      
    } else {
      res.status(400).json({ error: `Query type ${queryType} is not supported` });
    }
    
  } catch (error) {
    console.error('❌ Execution error:', error);
    res.status(500).json({ error: 'Failed to execute query: ' + error.message });
  }
});

// Execute SQL with JOIN support across multiple tables
function executeSQLWithJoins(sql, tables) {
  const sqlLower = sql.toLowerCase();
  
  // Check if it's a JOIN query
  if (sqlLower.includes('join')) {
    return executeJoinQuery(sql, tables);
  } else {
    // Single table query
    const fromMatch = sql.match(/from\s+(\w+)/i);
    if (fromMatch) {
      const tableName = fromMatch[1];
      const table = tables[tableName];
      if (table) {
        return executeSimpleSQL(sql, table.rows, table.columns);
      }
    }
  }
  
  return [];
}

// Execute JOIN queries
function executeJoinQuery(sql, tables) {
  const sqlLower = sql.toLowerCase();
  
  // Parse table names and aliases from JOIN
  // Match: FROM table1 alias1 JOIN table2 alias2
  const fromMatch = sql.match(/from\s+(\w+)(?:\s+(\w+))?\s+join/i);
  const joinMatch = sql.match(/join\s+(\w+)(?:\s+(\w+))?\s+on\s+(\w+)\.(.+?)\s*=\s*(\w+)\.(.+?)(?:\s+where|\s+order|\s+limit|$)/i);
  
  if (!fromMatch || !joinMatch) {
    console.log('⚠️ Could not parse JOIN query');
    return [];
  }
  
  const table1Name = fromMatch[1];
  const table1Alias = fromMatch[2] || table1Name;
  const table2Name = joinMatch[1];
  const table2Alias = joinMatch[2] || table2Name;
  const joinAlias1 = joinMatch[3];
  const joinCol1Raw = joinMatch[4].trim().replace(/`/g, '').replace(/"/g, '').replace(/'/g, '');
  const joinAlias2 = joinMatch[5];
  const joinCol2Raw = joinMatch[6].trim().replace(/`/g, '').replace(/"/g, '').replace(/'/g, '');
  
  console.log(`🔗 Joining ${table1Name} (${table1Alias}) and ${table2Name} (${table2Alias})`);
  console.log(`   ON ${joinAlias1}.${joinCol1Raw} = ${joinAlias2}.${joinCol2Raw}`);
  
  const table1 = tables[table1Name];
  const table2 = tables[table2Name];
  
  if (!table1 || !table2) {
    console.log('⚠️ One or both tables not found:', { table1Name, table2Name, available: Object.keys(tables) });
    return [];
  }
  
  // Find actual column names (handle line breaks)
  const findActualColumn = (table, colName) => {
    if (table.columns.includes(colName)) return colName;
    
    const normalized = colName.replace(/\s+/g, ' ').trim();
    for (const col of table.columns) {
      const normalizedCol = col.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
      if (normalizedCol === normalized) {
        return col;
      }
    }
    return colName;
  };
  
  const joinCol1 = findActualColumn(table1, joinCol1Raw);
  const joinCol2 = findActualColumn(table2, joinCol2Raw);
  
  console.log(`   Actual columns: ${joinCol1} = ${joinCol2}`);
  
  // Perform JOIN
  let joined = [];
  table1.rows.forEach(row1 => {
    table2.rows.forEach(row2 => {
      const val1 = String(row1[joinCol1] || '').trim();
      const val2 = String(row2[joinCol2] || '').trim();
      
      if (val1 === val2 && val1 !== '') {
        // Merge rows - ONLY add with aliases to avoid duplicates
        const mergedRow = {};
        
        // Add table1 columns with alias prefix
        Object.keys(row1).forEach(key => {
          mergedRow[`${table1Alias}.${key}`] = row1[key];
        });
        
        // Add table2 columns with alias prefix
        Object.keys(row2).forEach(key => {
          mergedRow[`${table2Alias}.${key}`] = row2[key];
        });
        
        joined.push(mergedRow);
      }
    });
  });
  
  console.log(`✅ JOIN produced ${joined.length} rows`);
  
  if (joined.length === 0) {
    console.log('⚠️ No matching rows found in JOIN');
    return [];
  }
  
  console.log('📄 Sample joined row keys:', joined.length > 0 ? Object.keys(joined[0]).slice(0, 5) : []);
  
  // Parse SELECT clause to get requested columns with aliases
  const selectMatch = sql.match(/select\s+([\s\S]*?)\s+from/i); // Use [\s\S] to match across lines
  const selectClause = selectMatch ? selectMatch[1].trim() : '';
  // Check if it's truly SELECT * (not alias.*)
  const isSelectStar = /^\s*\*\s*$/.test(selectClause) || /^\s*\w+\.\*\s*(?:,|$)/.test(selectClause);
  
  console.log(`🔍 SELECT clause: "${selectClause.substring(0, 100)}..."`);
  console.log(`   Is SELECT *: ${isSelectStar}`);
  
  // Apply WHERE, ORDER BY, LIMIT on joined data BEFORE projection
  let filtered = joined;
  
  if (sqlLower.includes('where')) {
    const whereMatch = sql.match(/where\s+(.*?)(?:\s+order by|\s+limit|$)/i);
    if (whereMatch) {
      const condition = whereMatch[1].trim();
      console.log('🔍 WHERE condition on JOIN:', condition);
      filtered = joined.filter(row => {
        // For JOIN queries, we need to handle aliased columns in the condition
        // Create a temporary row with both aliased and non-aliased versions for evaluation
        const evalRow = { ...row };
        
        // Add non-aliased versions for easier matching
        Object.keys(row).forEach(key => {
          if (key.includes('.')) {
            const colName = key.substring(key.indexOf('.') + 1);
            if (evalRow[colName] === undefined) {
              evalRow[colName] = row[key];
            }
          }
        });
        
        return evaluateCondition(evalRow, condition);
      });
      console.log(`✅ Filtered ${filtered.length} rows from ${joined.length} total`);
    }
  }
  
  if (sqlLower.includes('order by')) {
    const orderMatch = sql.match(/order by\s+(.+?)(?:\s+(asc|desc))?(?:\s+limit|\s*$)/i);
    if (orderMatch) {
      let orderExpr = orderMatch[1].trim().replace(/`/g, '');
      const dir = orderMatch[2]?.toLowerCase() || 'asc';
      
      console.log(`📊 ORDER BY expression: "${orderExpr}", direction: ${dir}`);
      
      // Check if it's a calculated expression (contains operators)
      const isCalculation = /[\*\/\+\-]/.test(orderExpr);
      
      if (isCalculation) {
        console.log('🧮 ORDER BY contains calculation - evaluating for each row');
        
        // Sort by evaluating the expression for each row
        filtered.sort((a, b) => {
          // Evaluate expression for row a
          let exprA = orderExpr;
          let exprB = orderExpr;
          
          // Find all column references (alias.column)
          const colMatches = [...orderExpr.matchAll(/(\w+)\.([^\s\*\/\+\-\)]+)/g)];
          
          colMatches.forEach(match => {
            const alias = match[1];
            const colName = match[2].trim();
            const fullMatch = match[0];
            
            // Normalize column name
            const normalizedCol = colName.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').replace(/\s*-\s*/g, '-').trim();
            
            // Find actual column in row a
            let valueA = null;
            for (const key in a) {
              if (key.startsWith(`${alias}.`)) {
                const actualCol = key.substring(alias.length + 1);
                const normalizedActual = actualCol.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').replace(/\s*-\s*/g, '-').trim();
                if (normalizedActual === normalizedCol) {
                  valueA = parseFloat(a[key]) || 0;
                  break;
                }
              }
            }
            
            // Find actual column in row b
            let valueB = null;
            for (const key in b) {
              if (key.startsWith(`${alias}.`)) {
                const actualCol = key.substring(alias.length + 1);
                const normalizedActual = actualCol.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').replace(/\s*-\s*/g, '-').trim();
                if (normalizedActual === normalizedCol) {
                  valueB = parseFloat(b[key]) || 0;
                  break;
                }
              }
            }
            
            // Replace in expressions
            if (valueA !== null) {
              exprA = exprA.replace(fullMatch, valueA.toString());
            }
            if (valueB !== null) {
              exprB = exprB.replace(fullMatch, valueB.toString());
            }
          });
          
          // Evaluate expressions
          try {
            const resultA = eval(exprA);
            const resultB = eval(exprB);
            console.log(`   Comparing: ${resultA} vs ${resultB}`);
            return dir === 'asc' ? resultA - resultB : resultB - resultA;
          } catch (e) {
            console.log(`   ⚠️ Evaluation error:`, e.message);
            return 0;
          }
        });
        
        console.log(`✅ Sorted by calculated expression`);
      } else {
        // Regular column sorting
        let col = orderExpr.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').replace(/\s*-\s*/g, '-').trim();
        
        // Handle aliased columns (e.g., "pd.Cost Price Total (USD)")
        let actualCol = col;
        
        // If column has alias prefix, use it directly
        if (col.includes('.')) {
          // Try to find the exact aliased column
          const normalizedCol = col.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').replace(/\s*-\s*/g, '-').trim();
          
          for (const key in filtered[0]) {
            const normalizedKey = key.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').replace(/\s*-\s*/g, '-').trim();
            if (normalizedKey === normalizedCol) {
              actualCol = key;
              console.log(`✓ Matched ORDER BY column: "${col}" → "${actualCol}"`);
              break;
            }
          }
        } else {
          // No alias prefix - try to find matching column
          if (filtered.length > 0 && filtered[0][col] === undefined) {
            const normalizedCol = col.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').replace(/\s*-\s*/g, '-').trim();
            
            for (const key in filtered[0]) {
              const normalizedKey = key.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').replace(/\s*-\s*/g, '-').trim();
              // Match either with or without alias prefix
              const keyWithoutAlias = key.includes('.') ? key.substring(key.indexOf('.') + 1) : key;
              const normalizedKeyWithoutAlias = keyWithoutAlias.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').replace(/\s*-\s*/g, '-').trim();
              
              if (normalizedKey === normalizedCol || normalizedKeyWithoutAlias === normalizedCol) {
                actualCol = key;
                console.log(`✓ Matched ORDER BY column: "${col}" → "${actualCol}"`);
                break;
              }
            }
          }
        }
        
        filtered.sort((a, b) => {
          let valA = a[actualCol];
          let valB = b[actualCol];
          
          // Try to parse as numbers
          const numA = parseFloat(valA);
          const numB = parseFloat(valB);
          
          if (!isNaN(numA) && !isNaN(numB)) {
            return dir === 'asc' ? numA - numB : numB - numA;
          }
          
          // String comparison
          if (valA === undefined) valA = '';
          if (valB === undefined) valB = '';
          return dir === 'asc' ? (valA > valB ? 1 : -1) : (valA < valB ? 1 : -1);
        });
        
        console.log(`✅ Sorted by column "${actualCol}" ${dir.toUpperCase()}`);
      }
    }
  }
  
  let offset = 0;
  if (sqlLower.includes('offset')) {
    const offsetMatch = sql.match(/offset\s+(\d+)/i);
    if (offsetMatch) offset = parseInt(offsetMatch[1]);
  }
  
  let limit = filtered.length;
  if (sqlLower.includes('limit')) {
    const limitMatch = sql.match(/limit\s+(\d+)/i);
    if (limitMatch) limit = parseInt(limitMatch[1]);
  }
  
  filtered = filtered.slice(offset, offset + limit);
  
  // NOW do the projection AFTER filtering/sorting/limiting
  if (selectMatch && !isSelectStar) {
    const selectClause = selectMatch[1].replace(/\s+/g, ' ').trim(); // Normalize whitespace
    const selectedCols = [];
    
    console.log('🔍 Parsing SELECT clause:', selectClause);
    
    // Parse columns - handle backticks, parentheses, and AS aliases
    const parts = [];
    let current = '';
    let inBackticks = false;
    let parenDepth = 0;
    
    for (let i = 0; i < selectClause.length; i++) {
      const char = selectClause[i];
      if (char === '`') {
        inBackticks = !inBackticks;
        current += char;
      } else if (char === '(' && !inBackticks) {
        parenDepth++;
        current += char;
      } else if (char === ')' && !inBackticks) {
        parenDepth--;
        current += char;
      } else if (char === ',' && !inBackticks && parenDepth === 0) {
        parts.push(current.trim());
        current = '';
      } else {
        current += char;
      }
    }
    if (current.trim()) {
      parts.push(current.trim());
    }
    
    console.log('🔍 Column parts:', parts);
    
    // Parse each part
    parts.forEach(part => {
      // Check if it's a calculated expression (contains operators like * or /)
      const isCalculation = /[\*\/\+\-]/.test(part) && !part.match(/^(\w+)\.`[^`]+`$/);
      
      if (isCalculation) {
        // It's a calculated column - extract the AS alias
        const asMatch = part.match(/\s+AS\s+(\w+)/i);
        if (asMatch) {
          const alias = asMatch[1];
          selectedCols.push({ type: 'calculated', expression: part, asName: alias });
          console.log(`✓ Parsed calculated column: ${part} AS ${alias}`);
        }
      } else {
        // Regular column: could be alias.`column` AS name, alias.`column`, or just `column`
        // Try with table prefix first
        let match = part.match(/(\w+)\.`([^`]+)`(?:\s+AS\s+(\w+))?/i);
        if (match) {
          const alias = match[1];
          const colName = match[2].trim();
          const asName = match[3] || colName;
          selectedCols.push({ type: 'column', alias, colName, asName });
          console.log(`✓ Parsed column: ${alias}.\`${colName}\` AS ${asName}`);
        } else {
          // Try without table prefix: just `column` or `column` AS name
          match = part.match(/`([^`]+)`(?:\s+AS\s+(\w+))?/i);
          if (match) {
            const colName = match[1].trim();
            const asName = match[2] || colName;
            selectedCols.push({ type: 'column', alias: null, colName, asName });
            console.log(`✓ Parsed column without prefix: \`${colName}\` AS ${asName}`);
          }
        }
      }
    });
    
    console.log('📋 Selected columns:', selectedCols);
    
    // Project only selected columns
    if (selectedCols.length > 0) {
      joined = joined.map(row => {
        const newRow = {};
        
        selectedCols.forEach(col => {
          if (col.type === 'calculated') {
            // For calculated columns, evaluate the expression
            // Extract column references from the expression
            const expr = col.expression.replace(/\s+AS\s+\w+/i, '').trim();
            
            // Match patterns like: (alias.`column` * alias.`column`) or (`column` * `column`)
            const colRefs = [];
            // Match alias.`column` format
            let colMatches = expr.matchAll(/(\w+)\.`([^`]+)`/g);
            for (const match of colMatches) {
              const tableAlias = match[1];
              const columnName = match[2];
              colRefs.push({ tableAlias, columnName, fullMatch: match[0], hasAlias: true });
            }
            
            // Also match standalone `column` format (without alias)
            const standaloneMatches = expr.matchAll(/`([^`]+)`/g);
            for (const match of standaloneMatches) {
              const columnName = match[1];
              // Skip if already matched with alias
              if (!colRefs.some(ref => ref.columnName === columnName)) {
                colRefs.push({ tableAlias: null, columnName, fullMatch: match[0], hasAlias: false });
              }
            }
            
            console.log(`🧮 Evaluating expression: ${expr}`);
            console.log(`   Column references:`, colRefs);
            
            // Replace column references with actual values
            let evalExpr = expr;
            colRefs.forEach(ref => {
              // Find the actual column value
              const normalizedRequested = ref.columnName
                .replace(/[\r\n]+/g, ' ')
                .replace(/\s+/g, ' ')
                .replace(/\s*-\s*/g, '-')
                .trim();
              
              let value = null;
              
              if (ref.hasAlias) {
                // Look for aliased column
                for (const rowKey in row) {
                  if (rowKey.startsWith(`${ref.tableAlias}.`)) {
                    const actualCol = rowKey.substring(ref.tableAlias.length + 1);
                    const normalizedActual = actualCol
                      .replace(/[\r\n]+/g, ' ')
                      .replace(/\s+/g, ' ')
                      .replace(/\s*-\s*/g, '-')
                      .trim();
                    
                    if (normalizedActual === normalizedRequested) {
                      value = row[rowKey];
                      console.log(`   Found value for ${ref.tableAlias}.${ref.columnName}: ${value}`);
                      break;
                    }
                  }
                }
              } else {
                // Look for column without alias - search all columns
                for (const rowKey in row) {
                  const actualCol = rowKey.includes('.') ? rowKey.substring(rowKey.indexOf('.') + 1) : rowKey;
                  const normalizedActual = actualCol
                    .replace(/[\r\n]+/g, ' ')
                    .replace(/\s+/g, ' ')
                    .replace(/\s*-\s*/g, '-')
                    .trim();
                  
                  if (normalizedActual === normalizedRequested) {
                    value = row[rowKey];
                    console.log(`   Found value for ${ref.columnName}: ${value}`);
                    break;
                  }
                }
              }
              
              // Replace in expression
              if (value !== null) {
                const numValue = parseFloat(value) || 0;
                evalExpr = evalExpr.replace(ref.fullMatch, numValue.toString());
              }
            });
            
            // Remove parentheses and evaluate
            evalExpr = evalExpr.replace(/[()]/g, '').trim();
            console.log(`   Evaluating: ${evalExpr}`);
            
            try {
              // Simple evaluation for multiplication/division
              const result = eval(evalExpr);
              newRow[col.asName] = result;
              console.log(`   Result: ${col.asName} = ${result}`);
            } catch (e) {
              console.log(`   ⚠️ Evaluation error:`, e.message);
              newRow[col.asName] = 0;
            }
          } else {
            // Regular column
            // Normalize the requested column name - remove line breaks, collapse spaces, remove spaces around hyphens and slashes
            const normalizedRequested = col.colName
              .replace(/[\r\n]+/g, ' ')
              .replace(/\s+/g, ' ')
              .replace(/\s*\/\s*/g, '/') // Handle forward slashes
              .replace(/\s*-\s*/g, '-') // Handle hyphens
              .trim();
            
            // Try to find matching column in row
            let found = false;
            
            // If column has table alias, search only in that table's columns
            if (col.alias) {
              for (const rowKey in row) {
                if (rowKey.startsWith(`${col.alias}.`)) {
                  const actualCol = rowKey.substring(col.alias.length + 1);
                  const normalizedActual = actualCol
                    .replace(/[\r\n]+/g, ' ')
                    .replace(/\s+/g, ' ')
                    .replace(/\s*\/\s*/g, '/') // Handle forward slashes
                    .replace(/\s*-\s*/g, '-') // Handle hyphens
                    .trim();
                  
                  if (normalizedActual === normalizedRequested) {
                    newRow[col.asName] = row[rowKey];
                    found = true;
                    console.log(`✓ Mapped column: ${col.alias}.${col.colName} → ${col.asName} = ${row[rowKey]}`);
                    break;
                  }
                }
              }
            } else {
              // No table alias specified - search across all tables
              for (const rowKey in row) {
                // Extract column name (remove table prefix if present)
                const actualCol = rowKey.includes('.') ? rowKey.substring(rowKey.indexOf('.') + 1) : rowKey;
                const normalizedActual = actualCol
                  .replace(/[\r\n]+/g, ' ')
                  .replace(/\s+/g, ' ')
                  .replace(/\s*\/\s*/g, '/') // Handle forward slashes
                  .replace(/\s*-\s*/g, '-') // Handle hyphens
                  .trim();
                
                if (normalizedActual === normalizedRequested) {
                  newRow[col.asName] = row[rowKey];
                  found = true;
                  console.log(`✓ Mapped column (no prefix): ${col.colName} → ${col.asName} = ${row[rowKey]}`);
                  break;
                }
              }
            }
            
            if (!found) {
              console.log(`⚠️ Column not found: ${col.alias ? col.alias + '.' : ''}${col.colName}`);
            }
          }
        });
        
        console.log('📄 Projected row:', newRow);
        return newRow;
      });
      
      console.log(`✅ Projected ${joined.length} rows with ${selectedCols.length} columns`);
      return joined; // Return projected data
    }
  } else if (isSelectStar) {
    // For SELECT * in JOIN queries, remove duplicate columns by keeping only aliased versions
    console.log('🔍 SELECT * in JOIN - removing duplicates');
    filtered = filtered.map(row => {
      const newRow = {};
      
      // Add all aliased columns
      Object.keys(row).forEach(key => {
        if (key.includes('.')) {
          newRow[key] = row[key];
        }
      });
      
      return newRow;
    });
  }
  
  return filtered;
}

// Simple SQL executor for in-memory data
function executeSimpleSQL(sql, data, columns) {
  const sqlLower = sql.toLowerCase();
  
  // Remove backticks from SQL for processing
  sql = sql.replace(/`/g, '');
  
  let filtered = [...data];
  
  // Handle WHERE clauses first
  if (sqlLower.includes('where')) {
    const whereMatch = sql.match(/where\s+(.*?)(?:\s+order by|\s+limit|$)/i);
    if (whereMatch) {
      const condition = whereMatch[1].trim();
      console.log('🔍 WHERE condition:', condition);
      console.log('📊 Available columns:', columns);
      console.log('📄 Sample row:', data[0]);
      filtered = data.filter(row => evaluateCondition(row, condition));
      console.log(`✅ Filtered ${filtered.length} rows from ${data.length} total`);
    }
  }
  
  // Handle ORDER BY
  if (sqlLower.includes('order by')) {
    const orderMatch = sql.match(/order by\s+(.+?)(?:\s+(asc|desc))?(?:\s+limit|\s+offset|$)/i);
    if (orderMatch) {
      let col = orderMatch[1].trim().replace(/`/g, '').replace(/"/g, '').replace(/'/g, '');
      const dir = orderMatch[2]?.toLowerCase() || 'asc';
      
      console.log(`📊 ORDER BY: column="${col}", direction="${dir}"`);
      
      // Find the actual column name in the data (handle line breaks)
      let actualCol = col;
      if (filtered.length > 0 && filtered[0][col] === undefined) {
        // Try to find column with line breaks
        const normalizedCol = col.replace(/\s+/g, ' ').trim();
        for (const key in filtered[0]) {
          const normalizedKey = key.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
          if (normalizedKey === normalizedCol) {
            actualCol = key;
            console.log(`✓ Matched ORDER BY column: "${col}" -> "${actualCol}"`);
            break;
          }
        }
      }
      
      filtered.sort((a, b) => {
        let valA = a[actualCol];
        let valB = b[actualCol];
        
        // Try to parse as numbers
        const numA = parseFloat(valA);
        const numB = parseFloat(valB);
        
        if (!isNaN(numA) && !isNaN(numB)) {
          // Numeric comparison
          return dir === 'asc' ? numA - numB : numB - numA;
        } else {
          // String comparison
          valA = String(valA || '').toLowerCase();
          valB = String(valB || '').toLowerCase();
          if (dir === 'asc') {
            return valA > valB ? 1 : valA < valB ? -1 : 0;
          } else {
            return valA < valB ? 1 : valA > valB ? -1 : 0;
          }
        }
      });
      
      console.log(`✅ Sorted ${filtered.length} rows by "${actualCol}" ${dir.toUpperCase()}`);
    }
  }
  
  // Handle OFFSET (must be before LIMIT)
  let offset = 0;
  if (sqlLower.includes('offset')) {
    const offsetMatch = sql.match(/offset\s+(\d+)/i);
    if (offsetMatch) {
      offset = parseInt(offsetMatch[1]);
    }
  }
  
  // Handle LIMIT
  let limit = filtered.length;
  if (sqlLower.includes('limit')) {
    const limitMatch = sql.match(/limit\s+(\d+)/i);
    if (limitMatch) {
      limit = parseInt(limitMatch[1]);
    }
  }
  
  // Apply OFFSET and LIMIT
  filtered = filtered.slice(offset, offset + limit);
  
  // Handle GROUP BY with optional HAVING
  if (sqlLower.includes('group by')) {
    const groupByMatch = sql.match(/group by\s+([^having]+?)(?:\s+having\s+(.+?))?(?:\s+order by|\s+limit|$)/i);
    if (groupByMatch) {
      const groupByCol = groupByMatch[1].trim().replace(/`/g, '').replace(/"/g, '').replace(/'/g, '');
      const havingClause = groupByMatch[2] ? groupByMatch[2].trim() : null;
      
      console.log(`📊 GROUP BY: ${groupByCol}${havingClause ? `, HAVING: ${havingClause}` : ''}`);
      
      // Find actual column name (handle line breaks)
      let actualGroupCol = groupByCol;
      if (filtered.length > 0 && filtered[0][groupByCol] === undefined) {
        const normalizedCol = groupByCol.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
        for (const key in filtered[0]) {
          const normalizedKey = key.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
          if (normalizedKey === normalizedCol) {
            actualGroupCol = key;
            break;
          }
        }
      }
      
      // Group the data
      const groups = {};
      filtered.forEach(row => {
        const groupKey = row[actualGroupCol];
        if (!groups[groupKey]) {
          groups[groupKey] = [];
        }
        groups[groupKey].push(row);
      });
      
      // Parse SELECT clause to find aggregate functions
      const selectMatch = sql.match(/select\s+(.*?)\s+from/i);
      if (selectMatch) {
        const selectClause = selectMatch[1].trim();
        const selectParts = selectClause.split(',').map(p => p.trim());
        
        // Build result rows for each group
        const groupedResults = [];
        
        for (const [groupValue, groupRows] of Object.entries(groups)) {
          const resultRow = {};
          
          selectParts.forEach(part => {
            // Check if it's an aggregate function
            const aggMatch = part.match(/(SUM|COUNT|AVG|MIN|MAX)\s*\(\s*([^)]+)\s*\)(?:\s+AS\s+(\w+))?/i);
            
            if (aggMatch) {
              const func = aggMatch[1].toUpperCase();
              let col = aggMatch[2].trim().replace(/`/g, '').replace(/"/g, '').replace(/'/g, '');
              const alias = aggMatch[3] || `${func}_${col}`;
              
              // Find actual column name
              if (col !== '*' && groupRows.length > 0 && groupRows[0][col] === undefined) {
                const normalizedCol = col.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
                for (const key in groupRows[0]) {
                  const normalizedKey = key.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
                  if (normalizedKey === normalizedCol) {
                    col = key;
                    break;
                  }
                }
              }
              
              // Calculate aggregate
              let aggResult;
              switch(func) {
                case 'SUM':
                  aggResult = groupRows.reduce((sum, row) => sum + (parseFloat(row[col]) || 0), 0);
                  break;
                case 'COUNT':
                  aggResult = col === '*' ? groupRows.length : groupRows.filter(r => r[col] !== null && r[col] !== undefined).length;
                  break;
                case 'AVG':
                  const sum = groupRows.reduce((s, row) => s + (parseFloat(row[col]) || 0), 0);
                  aggResult = groupRows.length > 0 ? sum / groupRows.length : 0;
                  break;
                case 'MIN':
                  aggResult = Math.min(...groupRows.map(r => parseFloat(r[col]) || Infinity));
                  break;
                case 'MAX':
                  aggResult = Math.max(...groupRows.map(r => parseFloat(r[col]) || -Infinity));
                  break;
              }
              
              resultRow[alias] = aggResult;
            } else {
              // It's a regular column (should be the GROUP BY column)
              const colName = part.replace(/`/g, '').replace(/"/g, '').replace(/'/g, '');
              resultRow[colName] = groupValue;
            }
          });
          
          // Apply HAVING clause if present
          if (havingClause) {
            // Evaluate HAVING condition on the aggregated result
            const havingMatch = havingClause.match(/(SUM|COUNT|AVG|MIN|MAX)\s*\([^)]+\)\s*([<>=!]+)\s*(\d+)/i);
            if (havingMatch) {
              const aggFunc = havingMatch[1].toUpperCase();
              const operator = havingMatch[2];
              const threshold = parseFloat(havingMatch[3]);
              
              // Find the aggregate value in resultRow
              const aggKey = Object.keys(resultRow).find(k => k.startsWith(aggFunc));
              if (aggKey) {
                const aggValue = resultRow[aggKey];
                let passes = false;
                
                switch(operator) {
                  case '>': passes = aggValue > threshold; break;
                  case '<': passes = aggValue < threshold; break;
                  case '>=': passes = aggValue >= threshold; break;
                  case '<=': passes = aggValue <= threshold; break;
                  case '=': case '==': passes = aggValue == threshold; break;
                  case '!=': case '<>': passes = aggValue != threshold; break;
                }
                
                if (!passes) return; // Skip this group
              }
            }
          }
          
          groupedResults.push(resultRow);
        }
        
        console.log(`✅ Grouped into ${groupedResults.length} groups`);
        return groupedResults;
      }
    }
  }
  
  // Handle aggregate functions (SUM, COUNT, AVG, MIN, MAX)
  const selectMatch = sql.match(/select\s+(.*?)\s+from/i);
  if (selectMatch) {
    const selectClause = selectMatch[1].trim();
    
    // Check for aggregate functions - handle column names with parentheses and special chars
    // Match: SUM(`column name`) or SUM(column name) or SUM(*) with optional AS alias
    const aggregateMatch = selectClause.match(/(SUM|COUNT|AVG|MIN|MAX)\s*\(\s*(?:`([^`]+)`|(\*)|([^)]+))\s*\)\s*(?:AS\s+([a-zA-Z_][a-zA-Z0-9_]*))?/i);
    
    if (aggregateMatch) {
      const func = aggregateMatch[1].toUpperCase();
      // Column can be in group 2 (with backticks), group 3 (*), or group 4 (without backticks)
      let column = aggregateMatch[2] || aggregateMatch[3] || aggregateMatch[4];
      if (column) column = column.trim();
      // Use the provided alias or create a simple default one
      const alias = aggregateMatch[5] || 'result';
      
      console.log(`📊 Aggregate: ${func}(\`${column}\`) AS ${alias}`);
      
      // Find actual column name (handle line breaks and special characters)
      let actualColumn = column;
      if (column !== '*' && filtered.length > 0) {
        if (filtered[0][column] === undefined) {
          const normalizedCol = column
            .replace(/[\r\n]+/g, ' ')
            .replace(/\s+/g, ' ')
            .replace(/\s*\/\s*/g, '/') // Handle forward slashes
            .replace(/\s*-\s*/g, '-') // Handle hyphens
            .trim();
          console.log(`🔍 Looking for column: "${normalizedCol}"`);
          console.log(`📋 Available columns:`, Object.keys(filtered[0]));
          
          for (const key in filtered[0]) {
            const normalizedKey = key
              .replace(/[\r\n]+/g, ' ')
              .replace(/\s+/g, ' ')
              .replace(/\s*\/\s*/g, '/') // Handle forward slashes
              .replace(/\s*-\s*/g, '-') // Handle hyphens
              .trim();
            if (normalizedKey === normalizedCol) {
              actualColumn = key;
              console.log(`✓ Matched aggregate column: "${column}" -> "${actualColumn}"`);
              break;
            }
          }
          
          if (actualColumn === column) {
            console.log(`⚠️ Column "${column}" not found in data!`);
          }
        } else {
          actualColumn = column;
        }
      }
      
      let result;
      
      switch(func) {
        case 'SUM':
          result = filtered.reduce((sum, row) => {
            const val = parseFloat(row[actualColumn]) || 0;
            return sum + val;
          }, 0);
          break;
          
        case 'COUNT':
          if (actualColumn === '*') {
            result = filtered.length;
          } else {
            result = filtered.filter(row => row[actualColumn] !== null && row[actualColumn] !== undefined).length;
          }
          break;
          
        case 'AVG':
          const sum = filtered.reduce((s, row) => s + (parseFloat(row[actualColumn]) || 0), 0);
          result = filtered.length > 0 ? sum / filtered.length : 0;
          break;
          
        case 'MIN':
          result = Math.min(...filtered.map(row => parseFloat(row[actualColumn]) || Infinity));
          break;
          
        case 'MAX':
          result = Math.max(...filtered.map(row => parseFloat(row[actualColumn]) || -Infinity));
          break;
      }
      
      // Return single row with aggregate result
      const resultRow = {};
      resultRow[alias] = result;
      return [resultRow];
    }
  }
  
  // Handle DISTINCT and column selection (skip if aggregate function present)
  if (!sqlLower.includes('select *')) {
    const selectMatch = sql.match(/select\s+(?:distinct\s+)?(.*?)\s+from/i);
    if (selectMatch) {
      const columnsStr = selectMatch[1].trim();
      
      // Skip column selection if there's an aggregate function
      const hasAggregate = /(SUM|COUNT|AVG|MIN|MAX)\s*\(/i.test(columnsStr);
      if (hasAggregate) {
        console.log('⏭️ Skipping column selection - aggregate function detected');
        return filtered;
      }
      
      // Parse selected columns - handle backticks and AS aliases properly
      // Split by comma but respect backticks
      const selectedCols = [];
      let current = '';
      let inBackticks = false;
      
      for (let i = 0; i < columnsStr.length; i++) {
        const char = columnsStr[i];
        
        if (char === '`') {
          inBackticks = !inBackticks;
        } else if (char === ',' && !inBackticks) {
          selectedCols.push(current.trim());
          current = '';
        } else {
          current += char;
        }
      }
      
      if (current.trim()) {
        selectedCols.push(current.trim());
      }
      
      // Process each column to handle AS aliases
      const processedCols = [];
      const aliasMapping = {}; // Maps alias to original column name
      
      selectedCols.forEach(col => {
        // Check if column has AS alias
        const asMatch = col.match(/^(.+?)\s+AS\s+(\w+)$/i);
        if (asMatch) {
          const originalCol = asMatch[1].replace(/`/g, '').trim();
          const alias = asMatch[2].trim();
          processedCols.push(originalCol);
          aliasMapping[originalCol] = alias;
          console.log(`✓ Parsed AS alias: "${originalCol}" AS "${alias}"`);
        } else {
          const cleanCol = col.replace(/`/g, '').trim();
          processedCols.push(cleanCol);
        }
      });
      
      console.log('📋 Selected columns:', processedCols);
      console.log('🏷️ Alias mapping:', aliasMapping);
      console.log('📊 Available columns:', columns);
      
      // Match selected columns with actual columns (handle line breaks)
      const validCols = [];
      const colMapping = {}; // Maps requested col name to actual col name
      
      processedCols.forEach(requestedCol => {
        // Try exact match first
        if (columns.includes(requestedCol)) {
          validCols.push(requestedCol);
          colMapping[requestedCol] = requestedCol;
        } else {
          // Normalize: replace line breaks with space, then collapse multiple spaces
          const normalizedRequested = requestedCol
            .replace(/[\r\n]+/g, ' ')
            .replace(/\s+/g, ' ')
            .replace(/\s*\/\s*/g, '/') // Handle forward slashes
            .replace(/\s*-\s*/g, '-') // Remove spaces around hyphens
            .trim();
          
          for (const actualCol of columns) {
            const normalizedActual = actualCol
              .replace(/[\r\n]+/g, ' ')
              .replace(/\s+/g, ' ')
              .replace(/\s*\/\s*/g, '/') // Handle forward slashes
              .replace(/\s*-\s*/g, '-') // Remove spaces around hyphens
              .trim();
            
            if (normalizedActual === normalizedRequested) {
              validCols.push(actualCol); // Use the actual column name
              colMapping[requestedCol] = actualCol;
              console.log(`✓ Matched column: "${requestedCol}" → "${actualCol}"`);
              break;
            }
          }
        }
      });
      
      console.log('✅ Valid columns:', validCols);
      console.log('🗺️ Column mapping:', colMapping);
      
      if (validCols.length > 0) {
        // Project only selected columns and apply aliases
        filtered = filtered.map(row => {
          const newRow = {};
          validCols.forEach(col => {
            const originalCol = Object.keys(colMapping).find(key => colMapping[key] === col) || col;
            const alias = aliasMapping[originalCol] || col;
            newRow[alias] = row[col];
          });
          return newRow;
        });
      }
    }
  }
  
  // Handle DISTINCT
  if (sqlLower.includes('distinct')) {
    const seen = new Set();
    filtered = filtered.filter(row => {
      const key = JSON.stringify(row);
      if (seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    });
  }
  
  return filtered;
}

function evaluateCondition(row, condition) {
  // Remove backticks and quotes
  condition = condition.replace(/`/g, '');
  
  console.log('🔍 Evaluating condition:', condition);
  console.log('📄 Row data:', row);
  
  // Handle AND/OR operators (compound conditions)
  // Split by OR first (lower precedence)
  if (condition.match(/\s+OR\s+/i)) {
    const orParts = condition.split(/\s+OR\s+/i);
    console.log('🔀 OR condition detected, parts:', orParts);
    return orParts.some(part => evaluateCondition(row, part.trim()));
  }
  
  // Split by AND (higher precedence)
  if (condition.match(/\s+AND\s+/i)) {
    const andParts = condition.split(/\s+AND\s+/i);
    console.log('🔀 AND condition detected, parts:', andParts);
    return andParts.every(part => evaluateCondition(row, part.trim()));
  }
  
  // Handle MONTH(column) = value (simpler format)
  const monthMatch = condition.match(/MONTH\(([^)]+)\)\s*=\s*(\d+)/i);
  if (monthMatch) {
    const col = monthMatch[1].trim();
    const month = parseInt(monthMatch[2]);
    const dateValue = row[col];
    
    console.log(`📅 Checking month: column="${col}", value="${dateValue}", target month=${month}`);
    
    if (dateValue) {
      const dateStr = String(dateValue);
      let rowMonth = 0;
      
      // Try different date formats
      // Format: DD-MM-YYYY or DD-MM-YY
      if (dateStr.includes('-')) {
        const parts = dateStr.split('-');
        if (parts.length === 3) {
          rowMonth = parseInt(parts[1]);
        }
      }
      // Format: M/D/YY or MM/DD/YYYY
      else if (dateStr.includes('/')) {
        const parts = dateStr.split('/');
        if (parts.length === 3) {
          rowMonth = parseInt(parts[0]); // Month is first in M/D/YY format
        }
      }
      
      console.log(`✓ Parsed month: ${rowMonth}, matches: ${rowMonth === month}`);
      return rowMonth === month;
    }
    console.log('✗ Date parsing failed');
    return false;
  }
  
  // Handle EXTRACT(MONTH FROM column) = value
  const extractMatch = condition.match(/EXTRACT\(MONTH FROM ([^)]+)\)\s*=\s*(\d+)/i);
  if (extractMatch) {
    const col = extractMatch[1].trim();
    const month = parseInt(extractMatch[2]);
    const dateValue = row[col];
    
    console.log(`📅 Checking month (EXTRACT): column="${col}", value="${dateValue}", target month=${month}`);
    
    if (dateValue) {
      const dateStr = String(dateValue);
      let rowMonth = 0;
      
      // Try different date formats
      if (dateStr.includes('-')) {
        const parts = dateStr.split('-');
        if (parts.length === 3) {
          rowMonth = parseInt(parts[1]);
        }
      } else if (dateStr.includes('/')) {
        const parts = dateStr.split('/');
        if (parts.length === 3) {
          rowMonth = parseInt(parts[0]);
        }
      }
      
      console.log(`✓ Parsed month: ${rowMonth}, matches: ${rowMonth === month}`);
      return rowMonth === month;
    }
    console.log('✗ Date parsing failed');
    return false;
  }
  
  // Handle YEAR function
  const yearMatch = condition.match(/YEAR\(([^)]+)\)\s*=\s*(\d+)/i);
  if (yearMatch) {
    const col = yearMatch[1].trim();
    const year = parseInt(yearMatch[2]);
    const dateValue = row[col];
    
    if (dateValue) {
      const dateStr = String(dateValue);
      let rowYear = 0;
      
      if (dateStr.includes('-')) {
        const parts = dateStr.split('-');
        if (parts.length === 3) {
          rowYear = parseInt(parts[2]);
          if (rowYear < 100) rowYear += 2000; // Convert 24 to 2024
        }
      } else if (dateStr.includes('/')) {
        const parts = dateStr.split('/');
        if (parts.length === 3) {
          rowYear = parseInt(parts[2]);
          if (rowYear < 100) rowYear += 2000;
        }
      }
      
      return rowYear === year;
    }
    return false;
  }
  
  // Handle subqueries in WHERE clause (e.g., WHERE price < (SELECT MAX(price) FROM table))
  const subqueryMatch = condition.match(/([^<>=!]+)\s*([<>=!]+)\s*\(SELECT\s+(.*?)\s+FROM\s+(\w+)\)/i);
  if (subqueryMatch) {
    const col = subqueryMatch[1].trim();
    const operator = subqueryMatch[2].trim();
    const selectExpr = subqueryMatch[3].trim();
    const subTableName = subqueryMatch[4].trim();
    
    console.log(`🔍 Subquery detected: ${col} ${operator} (SELECT ${selectExpr} FROM ${subTableName})`);
    
    // Execute the subquery to get the comparison value
    // The subquery should return a single value (aggregate function)
    if (selectExpr.match(/^(MAX|MIN|AVG|SUM|COUNT)\(/i)) {
      const aggMatch = selectExpr.match(/(MAX|MIN|AVG|SUM|COUNT)\(([^)]+)\)/i);
      if (aggMatch) {
        const aggFunc = aggMatch[1].toUpperCase();
        const aggCol = aggMatch[2].trim().replace(/`/g, '').replace(/'/g, '').replace(/"/g, '');
        
        // Get the table data from uploadedTables
        const subTable = uploadedTables[subTableName];
        if (!subTable) {
          console.log(`⚠️ Subquery table "${subTableName}" not found`);
          return false;
        }
        
        // Find the actual column name (handle line breaks)
        let actualAggCol = aggCol;
        if (subTable.rows.length > 0 && subTable.rows[0][aggCol] === undefined) {
          const normalizedAggCol = aggCol.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
          for (const key in subTable.rows[0]) {
            const normalizedKey = key.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
            if (normalizedKey === normalizedAggCol) {
              actualAggCol = key;
              break;
            }
          }
        }
        
        // Calculate aggregate value
        let subqueryResult;
        const values = subTable.rows.map(r => parseFloat(r[actualAggCol])).filter(v => !isNaN(v));
        
        switch(aggFunc) {
          case 'MAX':
            subqueryResult = Math.max(...values);
            break;
          case 'MIN':
            subqueryResult = Math.min(...values);
            break;
          case 'AVG':
            subqueryResult = values.reduce((a, b) => a + b, 0) / values.length;
            break;
          case 'SUM':
            subqueryResult = values.reduce((a, b) => a + b, 0);
            break;
          case 'COUNT':
            subqueryResult = values.length;
            break;
        }
        
        console.log(`✅ Subquery result: ${aggFunc}(${actualAggCol}) = ${subqueryResult}`);
        
        // Now evaluate the condition with the subquery result
        let rowValue = row[col];
        
        // Try to find the column with line breaks
        if (rowValue === undefined) {
          const normalizedCol = col.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
          for (const key in row) {
            const normalizedKey = key.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
            if (normalizedKey === normalizedCol) {
              rowValue = row[key];
              break;
            }
          }
        }
        
        const numRowValue = parseFloat(rowValue);
        
        if (!isNaN(numRowValue) && !isNaN(subqueryResult)) {
          console.log(`🔢 Comparing: ${numRowValue} ${operator} ${subqueryResult}`);
          switch(operator) {
            case '>=': return numRowValue >= subqueryResult;
            case '<=': return numRowValue <= subqueryResult;
            case '>': return numRowValue > subqueryResult;
            case '<': return numRowValue < subqueryResult;
            case '=': case '==': return numRowValue == subqueryResult;
            case '!=': case '<>': return numRowValue != subqueryResult;
          }
        }
      }
    }
    
    return false;
  }
  
  // Simple condition evaluator
  const operators = [
    { op: '>=', pattern: '>=' },
    { op: '<=', pattern: '<=' },
    { op: '!=', pattern: '!=' },
    { op: '>', pattern: '>' },
    { op: '<', pattern: '<' },
    { op: '=', pattern: '=' },
    { op: 'LIKE', pattern: 'LIKE' }
  ];
  
  for (const { op, pattern } of operators) {
    // Find the operator position in the condition
    const opIndex = op === 'LIKE' 
      ? condition.search(new RegExp(`\\s+${pattern}\\s+`, 'i'))
      : condition.indexOf(pattern);
    
    if (opIndex !== -1) {
      // Split manually at the operator position
      const col = condition.substring(0, opIndex).trim();
      const valueStart = op === 'LIKE' ? opIndex + pattern.length + 2 : opIndex + pattern.length;
      let value = condition.substring(valueStart).trim().replace(/'/g, '').replace(/"/g, '');
      
      // Remove alias prefix if present (e.g., "p.Column Name" -> "Column Name")
      let colName = col;
      if (col.includes('.')) {
        colName = col.substring(col.indexOf('.') + 1).trim();
      }
      
      // Handle column names - try exact match first
      let rowValue = row[colName];
      
      // If column not found, try alternative formats
      if (rowValue === undefined) {
        // Try with spaces instead of underscores
        const colWithSpaces = colName.replace(/_/g, ' ');
        if (row[colWithSpaces] !== undefined) {
          rowValue = row[colWithSpaces];
        }
        // Try with underscores instead of spaces
        else {
          const colWithUnderscores = colName.replace(/ /g, '_');
          if (row[colWithUnderscores] !== undefined) {
            rowValue = row[colWithUnderscores];
          }
        }
        
        // Try matching with line breaks removed from data columns
        if (rowValue === undefined) {
          const normalizedCol = colName
            .replace(/[\r\n]+/g, ' ')
            .replace(/\s+/g, ' ')
            .replace(/\s*\/\s*/g, '/') // Handle forward slashes
            .replace(/\s*-\s*/g, '-') // Remove spaces around hyphens
            .trim();
            
          for (const key in row) {
            const normalizedKey = key
              .replace(/[\r\n]+/g, ' ')
              .replace(/\s+/g, ' ')
              .replace(/\s*\/\s*/g, '/') // Handle forward slashes
              .replace(/\s*-\s*/g, '-') // Remove spaces around hyphens
              .trim();
              
            if (normalizedKey === normalizedCol) {
              rowValue = row[key];
              console.log(`✓ Column matched: "${colName}" -> "${key}"`);
              break;
            }
          }
        }
      }
      
      console.log(`🔍 Operator: ${op}, Column: "${col}", Value: "${value}", Row Value: "${rowValue}"`);
      
      // Check if the "value" is actually another column name (column-to-column comparison)
      let compareValue = value;
      let isColumnComparison = false;
      
      // Try to find if "value" is a column name in the row
      let valueAsColumn = row[value];
      if (valueAsColumn === undefined) {
        // Try with spaces instead of underscores
        const valueWithSpaces = value.replace(/_/g, ' ');
        if (row[valueWithSpaces] !== undefined) {
          valueAsColumn = row[valueWithSpaces];
        }
        // Try with underscores instead of spaces
        else {
          const valueWithUnderscores = value.replace(/ /g, '_');
          if (row[valueWithUnderscores] !== undefined) {
            valueAsColumn = row[valueWithUnderscores];
          }
        }
        
        // Try matching with line breaks removed
        if (valueAsColumn === undefined) {
          const normalizedValue = value
            .replace(/[\r\n]+/g, ' ')
            .replace(/\s+/g, ' ')
            .replace(/\s*\/\s*/g, '/') // Handle forward slashes
            .replace(/\s*-\s*/g, '-') // Remove spaces around hyphens
            .trim();
            
          for (const key in row) {
            const normalizedKey = key
              .replace(/[\r\n]+/g, ' ')
              .replace(/\s+/g, ' ')
              .replace(/\s*\/\s*/g, '/') // Handle forward slashes
              .replace(/\s*-\s*/g, '-') // Remove spaces around hyphens
              .trim();
              
            if (normalizedKey === normalizedValue) {
              valueAsColumn = row[key];
              isColumnComparison = true;
              console.log(`✓ Column-to-column comparison: "${col}" ${op} "${key}"`);
              break;
            }
          }
        } else {
          isColumnComparison = true;
        }
      } else {
        isColumnComparison = true;
      }
      
      // If it's a column-to-column comparison, use the column value
      if (isColumnComparison && valueAsColumn !== undefined) {
        compareValue = valueAsColumn;
        console.log(`🔄 Using column value: "${value}" = "${compareValue}"`);
      }
      // Handle LIKE operator
      if (op === 'LIKE') {
        const pattern = value.replace(/%/g, '.*');
        const result = new RegExp(`^${pattern}$`, 'i').test(String(rowValue));
        console.log(`✓ LIKE test: pattern="${pattern}", result=${result}`);
        return result;
      }
      
      // Handle percentage comparisons (e.g., "78%" > "40%")
      const isPercentageValue = String(compareValue).includes('%');
      const isPercentageRowValue = String(rowValue).includes('%');
      
      if (isPercentageValue || isPercentageRowValue) {
        // Extract numeric values from percentages
        const numValue = parseFloat(String(compareValue).replace('%', ''));
        const numRowValue = parseFloat(String(rowValue).replace('%', ''));
        
        console.log(`📊 Percentage comparison: ${numRowValue}% ${op} ${numValue}%`);
        
        if (!isNaN(numValue) && !isNaN(numRowValue)) {
          switch(op) {
            case '>=': return numRowValue >= numValue;
            case '<=': return numRowValue <= numValue;
            case '>': return numRowValue > numValue;
            case '<': return numRowValue < numValue;
            case '=': return numRowValue == numValue;
            case '!=': return numRowValue != numValue;
          }
        }
      }
      
      // Try numeric comparison - handle values that might have spaces or be strings
      const cleanValue = String(compareValue).trim();
      const cleanRowValue = String(rowValue).trim();
      
      // Check if both can be parsed as numbers
      const numValue = parseFloat(cleanValue);
      const numRowValue = parseFloat(cleanRowValue);
      
      if (!isNaN(numValue) && !isNaN(numRowValue)) {
        console.log(`🔢 Numeric comparison: ${numRowValue} ${op} ${numValue}`);
        let result;
        switch(op) {
          case '>=': result = numRowValue >= numValue; break;
          case '<=': result = numRowValue <= numValue; break;
          case '>': result = numRowValue > numValue; break;
          case '<': result = numRowValue < numValue; break;
          case '=': result = numRowValue == numValue; break;
          case '!=': result = numRowValue != numValue; break;
        }
        console.log(`   Result: ${result} (${numRowValue} ${op} ${numValue})`);
        return result;
      } else {
        // String comparison (case-insensitive for equality)
        const strRowValue = String(rowValue).trim().toLowerCase();
        const strValue = String(compareValue).trim().toLowerCase();
        console.log(`📝 String comparison: "${strRowValue}" ${op} "${strValue}"`);
        
        if (op === '=') {
          return strRowValue === strValue;
        } else if (op === '!=') {
          return strRowValue !== strValue;
        } else {
          // For other operators, use original case
          return String(rowValue).trim() !== String(compareValue).trim();
        }
      }
    }
  }
  return true;
}

// Original generate-sql endpoint (for default tables)

app.post('/api/generate-sql', authenticateToken, async (req, res) => {
  const { question } = req.body;
  const userId = req.user.id;
  
  const apiKey = process.env.GROQ_API_KEY;
  console.log('Groq API Key loaded:', apiKey ? `${apiKey.substring(0, 20)}...` : 'NOT FOUND');

  const prompt = `You are a senior data analyst and database engineer. Your job is to:
1. Understand the structure of the uploaded dataset.
2. Infer table name, column names, and data types from the dataset.
3. Convert user natural language questions into accurate SQL queries.
4. Ensure the SQL can be executed on the inferred schema.
5. Never assume columns that are not present in the dataset.
6. Never generate destructive queries (no INSERT, UPDATE, DELETE, DROP, ALTER).
7. Only generate SELECT queries.
8. Always use correct aggregation rules (GROUP BY when needed).
9. Use proper filtering and sorting based on the user request.
10. Optimize the query for clarity and correctness.
11. CRITICAL: Write SQL queries on a SINGLE LINE with proper spacing. Do NOT use line breaks within the SQL query.

Database Schema:
Table: employees
- emp_id (int) - Employee ID
- emp_name (varchar) - Employee Name
- salary (int) - Employee Salary
- dept_id (int) - Department ID (Foreign Key)

Table: departments
- dept_id (int) - Department ID (Primary Key)
- dept_name (varchar) - Department Name

If a user question cannot be answered using the dataset, respond with:
"ERROR: The question cannot be answered using the uploaded data."

Return output in this exact format:
SQL:
<generated SQL query on a single line>

Explanation:
<step-by-step explanation of what the query does>

EXAMPLE:
SQL:
SELECT * FROM employees WHERE dept_id = 1 AND salary > 60000

Explanation:
This query retrieves all employee records where the department ID is 1 and salary is greater than 60000.

User Question: ${question}`;

  try {
    console.log('📡 Calling Groq API...');
    const response = await axios.post(
      'https://api.groq.com/openai/v1/chat/completions',
      {
        model: 'llama-3.3-70b-versatile',
        messages: [
          {
            role: 'system',
            content: 'You are a senior data analyst and database engineer. Generate only valid SELECT SQL queries based on the given schema. Always provide SQL and explanation in the specified format.'
          },
          {
            role: 'user',
            content: prompt
          }
        ],
        temperature: 0.2,
        max_tokens: 300
      },
      {
        headers: {
          'Authorization': `Bearer ${apiKey}`,
          'Content-Type': 'application/json'
        }
      }
    );

    let content = response.data.choices[0].message.content.trim();
    console.log('✅ Groq response:', content);
    
    // Parse SQL and Explanation
    let sql = '';
    let explanation = '';
    
    if (content.includes('ERROR:')) {
      res.json({ error: content });
      return;
    }
    
    // Extract SQL
    const sqlMatch = content.match(/SQL:\s*([\s\S]*?)(?=Explanation:|$)/i);
    if (sqlMatch) {
      sql = sqlMatch[1].trim();
      sql = sql.replace(/```sql/g, '').replace(/```/g, '').trim();
      sql = sql.replace(/;$/, '');
      // Clean up line breaks and extra spaces in SQL
      sql = sql.replace(/\n/g, ' ').replace(/\s+/g, ' ').trim();
    }
    
    // Extract Explanation
    const explMatch = content.match(/Explanation:\s*([\s\S]*?)$/i);
    if (explMatch) {
      explanation = explMatch[1].trim();
    }

    console.log('✅ Parsed SQL:', sql);
    console.log('✅ Explanation:', explanation);
    
    // Save to history
    if (!queryHistory[userId]) {
      queryHistory[userId] = [];
    }
    queryHistory[userId].push({
      question,
      sql,
      explanation,
      timestamp: new Date().toISOString(),
      type: 'default'
    });
    
    res.json({ sql, explanation });
  } catch (error) {
    console.error('❌ Groq API Error:', error.response?.data || error.message);
    
    // Provide more specific error messages
    let errorMessage = 'Failed to generate SQL';
    
    if (error.code === 'ENOTFOUND' || error.message.includes('ENOTFOUND')) {
      errorMessage = 'Network error: Unable to connect to AI service. Please check your internet connection and try again.';
    } else if (error.response?.status === 401) {
      errorMessage = 'API authentication failed. Please check your API key.';
    } else if (error.response?.status === 429) {
      errorMessage = 'API rate limit exceeded. Please try again in a moment.';
    } else if (error.message) {
      errorMessage = `Error: ${error.message}`;
    }
    
    res.status(500).json({ error: errorMessage });
  }
});

// ============================================================================
// DEFAULT TABLES (employees, departments) - For Try Now page
// ============================================================================

const DEFAULT_TABLES_FILE = path.join(__dirname, 'data', 'default_tables.json');

// Initialize default tables with fallback data
let defaultTables = {
  employees: {
    columns: ['emp_id', 'emp_name', 'salary', 'dept_id'],
    rows: [
      { emp_id: 101, emp_name: 'Rahul', salary: 60000, dept_id: 1 },
      { emp_id: 102, emp_name: 'Anjali', salary: 55000, dept_id: 2 },
      { emp_id: 103, emp_name: 'Priya', salary: 70000, dept_id: 1 },
      { emp_id: 104, emp_name: 'Amit', salary: 45000, dept_id: 3 },
      { emp_id: 105, emp_name: 'Neha', salary: 80000, dept_id: 1 },
    ]
  },
  departments: {
    columns: ['dept_id', 'dept_name'],
    rows: [
      { dept_id: 1, dept_name: 'IT' },
      { dept_id: 2, dept_name: 'HR' },
      { dept_id: 3, dept_name: 'Finance' },
    ]
  }
};

// Load default tables from disk (if exists)
if (fs.existsSync(DEFAULT_TABLES_FILE)) {
  try {
    const data = fs.readFileSync(DEFAULT_TABLES_FILE, 'utf8');
    defaultTables = JSON.parse(data);
    console.log('📂 Loaded default tables from disk');
  } catch (error) {
    console.error('⚠️ Error loading default tables, using fallback data:', error.message);
  }
} else {
  // Save initial default tables to disk
  saveData(DEFAULT_TABLES_FILE, defaultTables);
  console.log('📂 Created default tables file with initial data');
}

// Execute query on default tables (employees, departments) - WITH RBAC
app.post('/api/execute-query', authenticateToken, (req, res) => {
  const { sql } = req.body;
  const userId = req.user.id;
  const userRole = req.user.role || 'user';
  
  try {
    console.log('🔍 Executing SQL on default tables:', sql);
    
    // Detect query type and check permissions
    const queryType = detectQueryType(sql);
    const allowed = hasPermission(userRole, queryType);
    
    console.log(`🔐 RBAC Check: ${req.user.username} (${userRole}) trying ${queryType} - ${allowed ? 'ALLOWED' : 'BLOCKED'}`);
    
    // Save to history
    if (!queryHistory[userId]) {
      queryHistory[userId] = [];
    }
    queryHistory[userId].push({
      sql,
      queryType,
      allowed,
      timestamp: new Date().toISOString(),
      type: 'default-execute'
    });
    saveData(HISTORY_FILE, queryHistory);
    
    // If not allowed, return blocked response
    if (!allowed) {
      return res.status(403).json({ 
        error: `Permission denied. ${queryType} queries require admin privileges.`
      });
    }
    
    // Execute based on query type
    let result;
    
    if (queryType === 'SELECT') {
      // Execute SQL with JOIN support
      result = executeSQLWithJoins(sql, defaultTables);
      console.log('✅ Query result count:', result.length);
      res.json({ 
        data: result, 
        columns: result.length > 0 ? Object.keys(result[0]) : [] 
      });
      
    } else if (queryType === 'INSERT') {
      // Execute INSERT
      result = executeInsert(sql, defaultTables);
      saveData(DEFAULT_TABLES_FILE, defaultTables); // Persist changes to disk
      res.json({ 
        success: true, 
        message: `Successfully inserted ${result.rowsAffected} row(s) into ${sql.match(/INTO\s+(\w+)/i)[1]}`,
        data: [],
        columns: []
      });
      
    } else if (queryType === 'DELETE') {
      // Execute DELETE
      result = executeDelete(sql, defaultTables);
      saveData(DEFAULT_TABLES_FILE, defaultTables); // Persist changes to disk
      res.json({ 
        success: true, 
        message: `Successfully deleted ${result.rowsAffected} row(s) from ${sql.match(/FROM\s+(\w+)/i)[1]}`,
        data: [],
        columns: []
      });
      
    } else if (queryType === 'UPDATE') {
      // Execute UPDATE
      result = executeUpdate(sql, defaultTables);
      saveData(DEFAULT_TABLES_FILE, defaultTables); // Persist changes to disk
      res.json({ 
        success: true, 
        message: `Successfully updated ${result.rowsAffected} row(s) in ${sql.match(/UPDATE\s+(\w+)/i)[1]}`,
        data: [],
        columns: []
      });
      
    } else {
      res.status(400).json({ error: `Query type ${queryType} is not supported` });
    }
    
  } catch (error) {
    console.error('❌ Execution error:', error);
    res.status(500).json({ error: 'Failed to execute query: ' + error.message });
  }
});

// Get default tables data (for Tables page)
app.get('/api/default-tables', authenticateToken, (req, res) => {
  try {
    // Return default tables in a format similar to uploaded tables
    const tables = Object.keys(defaultTables).map(tableName => ({
      name: tableName,
      columns: defaultTables[tableName].columns,
      rows: defaultTables[tableName].rows,
      rowCount: defaultTables[tableName].rows.length,
      isDefault: true
    }));
    
    res.json({ tables });
  } catch (error) {
    console.error('❌ Error fetching default tables:', error);
    res.status(500).json({ error: 'Failed to fetch default tables' });
  }
});

// ============================================================================
// USER MANAGEMENT ENDPOINTS (ADMIN ONLY)
// ============================================================================

// Middleware to check if user is admin
const requireAdmin = (req, res, next) => {
  if (req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Admin access required' });
  }
  next();
};

// Get all users (admin only)
app.get('/api/users', authenticateToken, requireAdmin, (req, res) => {
  try {
    // Return users without passwords
    const safeUsers = users.map(u => ({
      id: u.id,
      username: u.username,
      role: u.role,
      createdAt: u.createdAt
    }));
    res.json({ users: safeUsers });
  } catch (error) {
    console.error('❌ Error fetching users:', error);
    res.status(500).json({ error: 'Failed to fetch users' });
  }
});

// Create new user (admin only)
app.post('/api/users', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { username, password, role } = req.body;

    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password are required' });
    }

    if (!['admin', 'user'].includes(role)) {
      return res.status(400).json({ error: 'Role must be either "admin" or "user"' });
    }

    // Check if user already exists
    const existingUser = users.find(u => u.username === username);
    if (existingUser) {
      return res.status(400).json({ error: 'Username already exists' });
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(password, 10);

    // Create new user
    const newUser = {
      id: users.length > 0 ? Math.max(...users.map(u => u.id)) + 1 : 1,
      username,
      password: hashedPassword,
      role,
      createdAt: new Date().toISOString()
    };

    users.push(newUser);
    queryHistory[newUser.id] = [];
    
    // Save to disk
    saveData(USERS_FILE, users);
    saveData(HISTORY_FILE, queryHistory);

    console.log(`✅ User created: ${username} (${role})`);

    res.json({
      message: 'User created successfully',
      user: {
        id: newUser.id,
        username: newUser.username,
        role: newUser.role,
        createdAt: newUser.createdAt
      }
    });
  } catch (error) {
    console.error('❌ Error creating user:', error);
    res.status(500).json({ error: 'Failed to create user' });
  }
});

// Update user role (admin only)
app.put('/api/users/:id', authenticateToken, requireAdmin, (req, res) => {
  try {
    const userId = parseInt(req.params.id);
    const { role } = req.body;

    if (!['admin', 'user'].includes(role)) {
      return res.status(400).json({ error: 'Role must be either "admin" or "user"' });
    }

    const user = users.find(u => u.id === userId);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    // Prevent changing own role
    if (userId === req.user.id) {
      return res.status(400).json({ error: 'Cannot change your own role' });
    }

    user.role = role;
    saveData(USERS_FILE, users);

    console.log(`✅ User role updated: ${user.username} → ${role}`);

    res.json({
      message: 'User role updated successfully',
      user: {
        id: user.id,
        username: user.username,
        role: user.role,
        createdAt: user.createdAt
      }
    });
  } catch (error) {
    console.error('❌ Error updating user:', error);
    res.status(500).json({ error: 'Failed to update user' });
  }
});

// Delete user (admin only)
app.delete('/api/users/:id', authenticateToken, requireAdmin, (req, res) => {
  try {
    const userId = parseInt(req.params.id);

    const userIndex = users.findIndex(u => u.id === userId);
    if (userIndex === -1) {
      return res.status(404).json({ error: 'User not found' });
    }

    // Prevent deleting own account
    if (userId === req.user.id) {
      return res.status(400).json({ error: 'Cannot delete your own account' });
    }

    const deletedUser = users[userIndex];
    users.splice(userIndex, 1);
    
    // Clean up user data
    delete queryHistory[userId];
    
    saveData(USERS_FILE, users);
    saveData(HISTORY_FILE, queryHistory);

    console.log(`✅ User deleted: ${deletedUser.username}`);

    res.json({ message: 'User deleted successfully' });
  } catch (error) {
    console.error('❌ Error deleting user:', error);
    res.status(500).json({ error: 'Failed to delete user' });
  }
});

// Reset user password (admin only)
app.post('/api/users/:id/reset-password', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const userId = parseInt(req.params.id);
    const { newPassword } = req.body;

    if (!newPassword || newPassword.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters' });
    }

    const user = users.find(u => u.id === userId);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    // Hash new password
    user.password = await bcrypt.hash(newPassword, 10);
    saveData(USERS_FILE, users);

    console.log(`✅ Password reset for user: ${user.username}`);

    res.json({ message: 'Password reset successfully' });
  } catch (error) {
    console.error('❌ Error resetting password:', error);
    res.status(500).json({ error: 'Failed to reset password' });
  }
});

app.listen(PORT, () => {
  console.log(`Backend server running on http://localhost:${PORT}`);
});


// ============================================================================
// ADMIN QUERY EXECUTION FUNCTIONS (INSERT, DELETE, UPDATE)
// ============================================================================

// Execute INSERT query
function executeInsert(sql, tables) {
  // Parse INSERT INTO table_name (col1, col2) VALUES (val1, val2)
  const insertMatch = sql.match(/INSERT\s+INTO\s+(\w+)\s*\(([^)]+)\)\s*VALUES\s*\(([^)]+)\)/i);
  
  if (!insertMatch) {
    throw new Error('Invalid INSERT syntax. Use: INSERT INTO table_name (col1, col2) VALUES (val1, val2)');
  }
  
  const tableName = insertMatch[1];
  const columns = insertMatch[2].split(',').map(c => c.trim().replace(/`/g, ''));
  const values = insertMatch[3].split(',').map(v => {
    v = v.trim();
    // Remove quotes from string values
    if ((v.startsWith("'") && v.endsWith("'")) || (v.startsWith('"') && v.endsWith('"'))) {
      return v.slice(1, -1);
    }
    // Convert to number if numeric
    if (!isNaN(v)) {
      return parseFloat(v);
    }
    return v;
  });
  
  if (!tables[tableName]) {
    throw new Error(`Table '${tableName}' not found`);
  }
  
  if (columns.length !== values.length) {
    throw new Error('Number of columns and values must match');
  }
  
  // Create new row object
  const newRow = {};
  columns.forEach((col, idx) => {
    newRow[col] = values[idx];
  });
  
  // Add to table
  tables[tableName].rows.push(newRow);
  
  console.log(`✅ Inserted 1 row into ${tableName}:`, newRow);
  
  return { rowsAffected: 1, insertedRow: newRow };
}

// Execute DELETE query
function executeDelete(sql, tables) {
  // Parse DELETE FROM table_name WHERE condition
  const deleteMatch = sql.match(/DELETE\s+FROM\s+(\w+)(?:\s+WHERE\s+(.+))?/i);
  
  if (!deleteMatch) {
    throw new Error('Invalid DELETE syntax. Use: DELETE FROM table_name WHERE condition');
  }
  
  const tableName = deleteMatch[1];
  const whereClause = deleteMatch[2];
  
  if (!tables[tableName]) {
    throw new Error(`Table '${tableName}' not found`);
  }
  
  const originalCount = tables[tableName].rows.length;
  
  if (!whereClause) {
    // Delete all rows (dangerous!)
    tables[tableName].rows = [];
    console.log(`⚠️ Deleted ALL ${originalCount} rows from ${tableName}`);
    return { rowsAffected: originalCount };
  }
  
  // Filter rows that don't match the condition
  tables[tableName].rows = tables[tableName].rows.filter(row => {
    return !evaluateCondition(row, whereClause);
  });
  
  const deletedCount = originalCount - tables[tableName].rows.length;
  console.log(`✅ Deleted ${deletedCount} row(s) from ${tableName}`);
  
  return { rowsAffected: deletedCount };
}

// Execute UPDATE query
function executeUpdate(sql, tables) {
  // Parse UPDATE table_name SET col1=val1, col2=val2 WHERE condition
  const updateMatch = sql.match(/UPDATE\s+(\w+)\s+SET\s+(.+?)(?:\s+WHERE\s+(.+))?$/i);
  
  if (!updateMatch) {
    throw new Error('Invalid UPDATE syntax. Use: UPDATE table_name SET col1=val1 WHERE condition');
  }
  
  const tableName = updateMatch[1];
  const setClause = updateMatch[2];
  const whereClause = updateMatch[3];
  
  if (!tables[tableName]) {
    throw new Error(`Table '${tableName}' not found`);
  }
  
  // Parse SET clause
  const updates = {};
  setClause.split(',').forEach(assignment => {
    const [col, val] = assignment.split('=').map(s => s.trim());
    let value = val.replace(/`/g, '');
    
    // Remove quotes from string values
    if ((value.startsWith("'") && value.endsWith("'")) || (value.startsWith('"') && value.endsWith('"'))) {
      value = value.slice(1, -1);
    } else if (!isNaN(value)) {
      value = parseFloat(value);
    }
    
    updates[col.replace(/`/g, '')] = value;
  });
  
  let updatedCount = 0;
  
  // Update matching rows
  tables[tableName].rows.forEach(row => {
    const matches = whereClause ? evaluateCondition(row, whereClause) : true;
    
    if (matches) {
      Object.keys(updates).forEach(col => {
        row[col] = updates[col];
      });
      updatedCount++;
    }
  });
  
  console.log(`✅ Updated ${updatedCount} row(s) in ${tableName}`);
  
  return { rowsAffected: updatedCount };
}
