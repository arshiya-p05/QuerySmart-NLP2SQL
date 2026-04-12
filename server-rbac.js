/**
 * NLP-to-SQL Server with RBAC
 * Implements role-based access control with SQLite database
 */

const express = require('express');
const cors = require('cors');
const axios = require('axios');
const multer = require('multer');
const Papa = require('papaparse');
const XLSX = require('xlsx');
const fs = require('fs');
const path = require('path');
require('dotenv').config();

// Import RBAC modules
const { authenticateToken } = require('./middleware/auth');
const { checkPermission, requireAdmin, getPermissions } = require('./middleware/roleCheck');
const authController = require('./controllers/authController');
const queryController = require('./controllers/queryController');
const db = require('./config/database');

const app = express();
const PORT = 3001;

app.use(cors());
app.use(express.json());

// Configure multer for file uploads with security
const upload = multer({
  dest: 'uploads/',
  limits: {
    fileSize: 10 * 1024 * 1024, // 10MB limit
    files: 1 // Single file only
  },
  fileFilter: (req, file, cb) => {
    const allowedMimes = [
      'text/csv',
      'application/vnd.ms-excel',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    ];
    
    if (allowedMimes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Invalid file type. Only CSV and Excel files are allowed.'));
    }
  }
});

// Create uploads directory
const UPLOADS_DIR = path.join(__dirname, 'uploads');
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

// In-memory storage for uploaded tables (per session)
let uploadedTables = {};

console.log('🚀 Starting NLP-to-SQL Server with RBAC...');
console.log('📊 Database: SQLite (sql.js)');
console.log('🔐 Authentication: JWT');
console.log('👥 Roles: Admin (full access) | User (read-only)');

// ============================================================================
// AUTHENTICATION ROUTES
// ============================================================================

// Register new user
app.post('/api/register', authController.register);

// Login
app.post('/api/login', authController.login);

// Refresh access token
app.post('/api/refresh-token', authController.refreshAccessToken);

// Logout
app.post('/api/logout', authenticateToken, authController.logout);

// Logout from all devices
app.post('/api/logout-all', authenticateToken, authController.logoutAll);

// Get current user info
app.get('/api/user', authenticateToken, authController.getCurrentUser);

// Get user permissions
app.get('/api/permissions', authenticateToken, (req, res) => {
  const permissions = getPermissions(req.user.role);
  res.json({
    success: true,
    role: req.user.role,
    permissions
  });
});

// ============================================================================
// QUERY ROUTES (WITH RBAC)
// ============================================================================

// Process natural language query with RBAC
app.post('/api/query', authenticateToken, checkPermission, queryController.processQuery);

// Get query history — unified from DB logs
app.get('/api/history', authenticateToken, async (req, res) => {
  try {
    const userId = req.user.id;
    const [rows] = await db.query(
      `SELECT 
        natural_language_query AS question,
        generated_sql AS sql,
        query_type AS queryType,
        execution_status AS status,
        created_at AS timestamp
       FROM query_logs 
       WHERE user_id = ? 
       ORDER BY created_at DESC 
       LIMIT 100`,
      [userId]
    );
    const history = rows.map(h => ({
      ...h,
      type: h.question && h.question.length > 0 ? 'uploaded' : 'default',
      allowed: h.status === 'executed'
    }));
    res.json({ success: true, history });
  } catch (err) {
    console.error('History error:', err);
    res.json({ success: true, history: [] });
  }
});

// Clear history
app.delete('/api/history', authenticateToken, async (req, res) => {
  try {
    await db.query('DELETE FROM query_logs WHERE user_id = ?', [req.user.id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Failed to clear history' });
  }
});
app.get('/api/stats', authenticateToken, queryController.getQueryStats);

// Helper: log a query to DB
async function logQueryToDB(userId, username, role, question, sql, queryType, status) {
  try {
    await db.query(
      `INSERT INTO query_logs (user_id, username, role, natural_language_query, generated_sql, query_type, execution_status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [userId, username, role, question || '', sql || '', queryType || 'SELECT', status || 'executed', new Date().toISOString()]
    );
  } catch (e) {
    console.error('Failed to log query:', e.message);
  }
}

// ============================================================================
// FILE UPLOAD ROUTES (EXISTING FUNCTIONALITY)
// ============================================================================

// Upload CSV/Excel file
app.post('/api/upload', authenticateToken, upload.single('file'), (req, res) => {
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
      data = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName]);
    }
    else {
      fs.unlinkSync(filePath);
      return res.status(400).json({ error: 'Unsupported file format' });
    }

    // Clean up uploaded file
    fs.unlinkSync(filePath);

    if (data.length === 0) {
      return res.status(400).json({ error: 'File is empty' });
    }

    // Normalize column names: trim, replace spaces/special chars with underscores
    const normalizeCol = (col) => col.trim().replace(/[\s\(\)\/\-\.]+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '');

    const rawColumns = Object.keys(data[0]);
    const columns = rawColumns.map(normalizeCol);

    // Remap all rows to use normalized column names
    data = data.map(row => {
      const newRow = {};
      rawColumns.forEach((raw, i) => { newRow[columns[i]] = row[raw]; });
      return newRow;
    });

    // Infer schema
    const schema = {};
    columns.forEach(col => {
      const sampleValues = data.slice(0, 10).map(row => row[col]).filter(val => val !== '' && val !== null && val !== undefined);
      const allNumbers = sampleValues.length > 0 && sampleValues.every(val => !isNaN(val) && String(val).trim() !== '');
      schema[col] = allNumbers ? 'number' : 'string';
    });

    const tableName = file.originalname.split('.')[0].replace(/[^a-zA-Z0-9]/g, '_');

    // Detect relationships between tables (normalized column names)
    const relationships = [];
    Object.keys(uploadedTables).forEach(existingTable => {
      const existingCols = uploadedTables[existingTable].columns;
      const commonColumns = columns.filter(col => existingCols.includes(col));
      if (commonColumns.length > 0) {
        relationships.push({ table1: existingTable, table2: tableName, commonColumns });
      }
    });

    // Store table data
    uploadedTables[tableName] = {
      tableName,
      columns,
      rows: data,
      schema
    };

    console.log(`✅ File uploaded by ${req.user.username}: ${tableName} (${data.length} rows)`);

    res.json({
      success: true,
      tableName,
      rowCount: data.length,
      columns,
      schema,
      preview: data.slice(0, 5),
      relationships,
      allTables: Object.keys(uploadedTables)
    });
  } catch (error) {
    console.error('Upload error:', error);
    res.status(500).json({ error: 'Failed to process file' });
  }
});

// Get uploaded tables
app.get('/api/tables', authenticateToken, (req, res) => {
  const tables = Object.keys(uploadedTables).map(name => ({
    tableName: name,
    rowCount: uploadedTables[name].rows.length,
    columns: uploadedTables[name].columns
  }));
  
  res.json({ tables });
});

// Clear uploaded tables
app.post('/api/clear-tables', authenticateToken, (req, res) => {
  uploadedTables = {};
  console.log(`🗑️ Tables cleared by ${req.user.username}`);
  res.json({ success: true });
});

// Get a specific table's data
app.get('/api/table/:tableName', authenticateToken, (req, res) => {
  const { tableName } = req.params;
  const table = uploadedTables[tableName];
  if (!table) {
    return res.status(404).json({ error: 'Table not found' });
  }
  res.json({
    tableName: table.tableName,
    columns: table.columns,
    rows: table.rows,
    rowCount: table.rows.length
  });
});

// Get schema for all uploaded tables
app.get('/api/schema', authenticateToken, (req, res) => {
  const schema = {};
  Object.keys(uploadedTables).forEach(tableName => {
    const table = uploadedTables[tableName];
    schema[tableName] = {
      columns: table.columns,
      schema: table.schema
    };
  });
  res.json({ schema });
});

// Default tables endpoint (built-in sample data)
app.get('/api/default-tables', authenticateToken, (req, res) => {
  const defaultTables = [
    {
      name: 'employees',
      rowCount: 5,
      columns: ['emp_id', 'emp_name', 'salary', 'dept_id'],
      rows: [
        { emp_id: 1, emp_name: 'Alice', salary: 70000, dept_id: 1 },
        { emp_id: 2, emp_name: 'Bob', salary: 55000, dept_id: 2 },
        { emp_id: 3, emp_name: 'Charlie', salary: 80000, dept_id: 1 },
        { emp_id: 4, emp_name: 'Diana', salary: 60000, dept_id: 3 },
        { emp_id: 5, emp_name: 'Eve', salary: 75000, dept_id: 2 }
      ]
    },
    {
      name: 'departments',
      rowCount: 3,
      columns: ['dept_id', 'dept_name'],
      rows: [
        { dept_id: 1, dept_name: 'Engineering' },
        { dept_id: 2, dept_name: 'Marketing' },
        { dept_id: 3, dept_name: 'HR' }
      ]
    }
  ];
  res.json({ tables: defaultTables });
});

// ─── SQL Execution Engine ────────────────────────────────────────────────────

// Strip backticks/quotes from identifier
function stripQuotes(s) {
  return (s || '').trim().replace(/^[`"']|[`"']$/g, '');
}

// Resolve a column reference like "t.col" or "col" from a merged row
// aliasMap: { alias -> tableName }
function resolveCol(ref, row, aliasMap) {
  ref = stripQuotes(ref).trim();
  if (ref.includes('.')) {
    const [tAlias, col] = ref.split('.').map(stripQuotes);
    const tName = aliasMap[tAlias] || tAlias;
    // Try alias-prefixed, then tableName-prefixed, then bare
    if (row[`${tAlias}.${col}`] !== undefined) return row[`${tAlias}.${col}`];
    if (row[`${tName}.${col}`] !== undefined) return row[`${tName}.${col}`];
    if (row[col] !== undefined) return row[col];
    return undefined;
  }
  // No table prefix — search all keys case-insensitively (bare key wins first)
  if (row[ref] !== undefined) return row[ref];
  const lower = ref.toLowerCase();
  for (const k of Object.keys(row)) {
    const bare = k.includes('.') ? k.split('.').pop() : k;
    if (bare.toLowerCase() === lower) return row[k];
  }
  return undefined;
}

// Evaluate a single WHERE condition against a merged row
function evaluateCondition(condition, row, aliasMap) {
  condition = condition.trim();

  // ── Resolve scalar subqueries first ──────────────────────────────────────
  condition = resolveSubqueries(condition);

  // Handle AND / OR — split carefully (not inside parentheses)
  const andParts = splitOutsideParens(condition, /\bAND\b/i);
  if (andParts.length > 1) return andParts.every(p => evaluateCondition(p.trim(), row, aliasMap));
  const orParts = splitOutsideParens(condition, /\bOR\b/i);
  if (orParts.length > 1) return orParts.some(p => evaluateCondition(p.trim(), row, aliasMap));

  // Strip outer parens if the whole condition is wrapped
  if (/^\([\s\S]+\)$/.test(condition)) {
    const inner = condition.slice(1, -1).trim();
    // Only strip if parens are balanced around the whole thing
    if (isBalanced(inner)) condition = inner;
  }

  // IS NULL / IS NOT NULL
  if (/IS\s+NOT\s+NULL$/i.test(condition)) {
    const col = condition.replace(/\s+IS\s+NOT\s+NULL$/i, '').trim();
    const v = resolveCol(col, row, aliasMap);
    return v !== null && v !== undefined && v !== '';
  }
  if (/IS\s+NULL$/i.test(condition)) {
    const col = condition.replace(/\s+IS\s+NULL$/i, '').trim();
    const v = resolveCol(col, row, aliasMap);
    return v === null || v === undefined || v === '';
  }

  // BETWEEN
  const betweenMatch = condition.match(/^(.+?)\s+BETWEEN\s+(.+?)\s+AND\s+(.+)$/i);
  if (betweenMatch) {
    const lv = evalExpr(betweenMatch[1].trim(), row, aliasMap);
    const lo = evalExpr(betweenMatch[2].trim(), row, aliasMap);
    const hi = evalExpr(betweenMatch[3].trim(), row, aliasMap);
    return lv >= lo && lv <= hi;
  }

  // NOT BETWEEN
  const notBetweenMatch = condition.match(/^(.+?)\s+NOT\s+BETWEEN\s+(.+?)\s+AND\s+(.+)$/i);
  if (notBetweenMatch) {
    const lv = evalExpr(notBetweenMatch[1].trim(), row, aliasMap);
    const lo = evalExpr(notBetweenMatch[2].trim(), row, aliasMap);
    const hi = evalExpr(notBetweenMatch[3].trim(), row, aliasMap);
    return lv < lo || lv > hi;
  }

  // IN (...)
  const inMatch = condition.match(/^(.+?)\s+IN\s*\(([^)]+)\)$/i);
  if (inMatch) {
    const lv = resolveCol(inMatch[1].trim(), row, aliasMap) ?? evalExpr(inMatch[1].trim(), row, aliasMap);
    const inVals = inMatch[2].split(',').map(v => v.trim().replace(/^['"]|['"]$/g, ''));
    return inVals.some(v => String(lv ?? '').toLowerCase() === v.toLowerCase());
  }

  // NOT IN (...)
  const notInMatch = condition.match(/^(.+?)\s+NOT\s+IN\s*\(([^)]+)\)$/i);
  if (notInMatch) {
    const lv = resolveCol(notInMatch[1].trim(), row, aliasMap) ?? evalExpr(notInMatch[1].trim(), row, aliasMap);
    const inVals = notInMatch[2].split(',').map(v => v.trim().replace(/^['"]|['"]$/g, ''));
    return !inVals.some(v => String(lv ?? '').toLowerCase() === v.toLowerCase());
  }

  // LIKE
  const likeMatch = condition.match(/^(.+?)\s+LIKE\s+(['"])(.*?)\2$/i);
  if (likeMatch) {
    const lv = String(resolveCol(likeMatch[1].trim(), row, aliasMap) ?? '').toLowerCase();
    const pattern = likeMatch[3].toLowerCase();
    if (pattern.startsWith('%') && pattern.endsWith('%')) return lv.includes(pattern.slice(1, -1));
    if (pattern.startsWith('%')) return lv.endsWith(pattern.slice(1));
    if (pattern.endsWith('%')) return lv.startsWith(pattern.slice(0, -1));
    return lv === pattern;
  }

  // Comparison operators: left op right
  // Left side can be arithmetic expression like (col1 * 1.0 / (col2 + col3))
  const cmpMatch = condition.match(/^([\s\S]+?)\s*(>=|<=|!=|<>|=|>|<)\s*([\s\S]+)$/);
  if (cmpMatch) {
    const leftExpr = cmpMatch[1].trim();
    const op = cmpMatch[2];
    const rightExpr = cmpMatch[3].trim().replace(/^['"]|['"]$/g, '');

    // Evaluate left side — try column first, then arithmetic
    let lv = resolveCol(leftExpr, row, aliasMap);
    if (lv === undefined || lv === null) lv = evalExpr(leftExpr, row, aliasMap);

    // Evaluate right side — try numeric, then column, then arithmetic
    let rv;
    const rvNum = parseFloat(rightExpr);
    if (!isNaN(rvNum) && String(rvNum) === rightExpr.trim()) {
      rv = rvNum;
    } else {
      rv = resolveCol(rightExpr, row, aliasMap);
      if (rv === undefined || rv === null) rv = evalExpr(rightExpr, row, aliasMap);
      if (isNaN(rv)) rv = rightExpr; // treat as string
    }

    const lvNum = parseFloat(lv), rvNumVal = parseFloat(rv);
    const useNum = !isNaN(lvNum) && !isNaN(rvNumVal);
    const l = useNum ? lvNum : String(lv ?? '').toLowerCase();
    const r = useNum ? rvNumVal : String(rv ?? '').toLowerCase();

    switch (op) {
      case '>':  return l > r;
      case '<':  return l < r;
      case '>=': return l >= r;
      case '<=': return l <= r;
      case '=':  return String(lv ?? '').toLowerCase() === String(rv ?? '').toLowerCase();
      case '!=': case '<>': return String(lv ?? '').toLowerCase() !== String(rv ?? '').toLowerCase();
    }
  }

  return true; // can't parse — don't filter out
}

// Split a string by a regex delimiter, but only outside parentheses
function splitOutsideParens(str, delimRegex) {
  const parts = [];
  let depth = 0, last = 0;
  for (let i = 0; i < str.length; i++) {
    if (str[i] === '(') depth++;
    else if (str[i] === ')') depth--;
    else if (depth === 0) {
      const sub = str.slice(i);
      const m = sub.match(delimRegex);
      if (m && sub.indexOf(m[0]) === 0) {
        parts.push(str.slice(last, i));
        last = i + m[0].length;
        i = last - 1;
      }
    }
  }
  parts.push(str.slice(last));
  return parts.length > 1 ? parts : [str];
}

function isBalanced(str) {
  let d = 0;
  for (const c of str) { if (c === '(') d++; else if (c === ')') d--; if (d < 0) return false; }
  return d === 0;
}

// Parse FROM clause: returns { baseTable, baseAlias, joins: [{type, table, alias, on}] }
function parseFrom(fromClause) {
  // Strip trailing clauses
  fromClause = fromClause.replace(/\s+(WHERE|ORDER\s+BY|GROUP\s+BY|HAVING|LIMIT).*/i, '').trim();

  // Find first JOIN keyword (not inside parens)
  let firstJoinIdx = -1;
  let depth = 0;
  for (let i = 0; i < fromClause.length; i++) {
    if (fromClause[i] === '(') depth++;
    else if (fromClause[i] === ')') depth--;
    else if (depth === 0) {
      const sub = fromClause.slice(i);
      if (/^(LEFT\s+(?:OUTER\s+)?JOIN|RIGHT\s+(?:OUTER\s+)?JOIN|INNER\s+JOIN|JOIN)\s/i.test(sub)) {
        firstJoinIdx = i;
        break;
      }
    }
  }

  const basePart = (firstJoinIdx === -1 ? fromClause : fromClause.slice(0, firstJoinIdx)).trim();

  // Base can be a subquery: (SELECT ...) alias
  let baseTable, baseAlias, baseSubquery = null;
  if (basePart.startsWith('(')) {
    const block = extractSubquery(basePart, 0);
    baseSubquery = block ? block.slice(1, -1).trim() : null;
    const afterBlock = basePart.slice(block ? block.length : 0).trim().replace(/^AS\s+/i, '');
    baseAlias = stripQuotes(afterBlock.split(/\s+/)[0]) || 'sub';
    baseTable = baseAlias;
  } else {
    const parts = basePart.split(/\s+(?:AS\s+)?/i);
    baseTable = stripQuotes(parts[0]);
    baseAlias = parts[1] ? stripQuotes(parts[1]) : baseTable;
  }

  // Parse JOIN clauses (handling subqueries in join source)
  const joins = [];
  if (firstJoinIdx !== -1) {
    let rest = fromClause.slice(firstJoinIdx);
    const joinTypeRegex = /^(LEFT\s+(?:OUTER\s+)?JOIN|RIGHT\s+(?:OUTER\s+)?JOIN|INNER\s+JOIN|JOIN)\s+/i;

    while (rest.length > 0) {
      const typeMatch = rest.match(joinTypeRegex);
      if (!typeMatch) break;
      const joinType = typeMatch[1].toUpperCase();
      rest = rest.slice(typeMatch[0].length).trim();

      let joinTable, joinAlias, joinSubquery = null;

      if (rest.startsWith('(')) {
        // Subquery as join source
        const block = extractSubquery(rest, 0);
        joinSubquery = block ? block.slice(1, -1).trim() : null;
        rest = rest.slice(block ? block.length : 0).trim().replace(/^AS\s+/i, '');
        const aliasPart = rest.match(/^([\w]+)/);
        joinAlias = aliasPart ? stripQuotes(aliasPart[1]) : 'sub';
        joinTable = joinAlias;
        rest = rest.slice(aliasPart ? aliasPart[0].length : 0).trim();
      } else {
        const tablePart = rest.match(/^([`"']?[\w]+[`"']?)\s*(?:AS\s+)?([`"']?[\w]*[`"']?)?/i);
        joinTable = tablePart ? stripQuotes(tablePart[1]) : '';
        joinAlias = (tablePart && tablePart[2]) ? stripQuotes(tablePart[2]) : joinTable;
        rest = rest.slice(tablePart ? tablePart[0].length : 0).trim();
      }

      // Extract ON clause (up to next JOIN keyword, outside parens)
      const onMatch = rest.match(/^ON\s+/i);
      if (!onMatch) break;
      rest = rest.slice(onMatch[0].length);

      // Find end of ON clause (next JOIN keyword outside parens)
      let onEnd = rest.length;
      let d = 0;
      for (let i = 0; i < rest.length; i++) {
        if (rest[i] === '(') d++;
        else if (rest[i] === ')') d--;
        else if (d === 0 && /^(LEFT\s+(?:OUTER\s+)?JOIN|RIGHT\s+(?:OUTER\s+)?JOIN|INNER\s+JOIN|JOIN)\s/i.test(rest.slice(i))) {
          onEnd = i;
          break;
        }
      }

      const onClause = rest.slice(0, onEnd).trim();
      rest = rest.slice(onEnd).trim();

      joins.push({ type: joinType, table: joinTable, alias: joinAlias || joinTable, on: onClause, subquery: joinSubquery });
    }
  }

  return { baseTable, baseAlias, baseSubquery, joins };
}

// Perform JOIN: returns merged rows with prefixed keys "alias.col"
function performJoins(baseTable, baseAlias, joins, aliasMap, baseSubquery) {
  let baseRows;

  if (baseSubquery) {
    // Execute subquery to get base rows
    const subResult = executeOnUploadedTables(baseSubquery);
    baseRows = subResult.data.map(r => {
      const out = {};
      for (const k of Object.keys(r)) {
        out[`${baseAlias}.${k}`] = r[k];
      }
      return out;
    });
  } else {
    if (!uploadedTables[baseTable]) throw new Error(`Table "${baseTable}" not found`);
    baseRows = uploadedTables[baseTable].rows.map(r => {
      const out = {};
      for (const k of Object.keys(r)) {
        out[`${baseAlias}.${k}`] = r[k];
        out[`${baseTable}.${k}`] = r[k];
      }
      return out;
    });
  }

  let rows = baseRows;

  for (const join of joins) {
    let jRows;

    if (join.subquery) {
      // Execute subquery to get join rows
      const subResult = executeOnUploadedTables(join.subquery);
      jRows = { columns: subResult.columns, rows: subResult.data };
    } else {
      const jTable = uploadedTables[join.table];
      if (!jTable) throw new Error(`Table "${join.table}" not found`);
      jRows = jTable;
    }

    const onMatch = join.on.match(/([`"']?[\w.]+[`"']?)\s*=\s*([`"']?[\w.]+[`"']?)/i);
    if (!onMatch) throw new Error(`Cannot parse JOIN ON: ${join.on}`);

    const leftRef = stripQuotes(onMatch[1]);
    const rightRef = stripQuotes(onMatch[2]);

    const merged = [];
    for (const leftRow of rows) {
      let matched = false;
      for (const rightRow of jRows.rows) {
        const prefixedRight = {};
        for (const k of Object.keys(rightRow)) {
          prefixedRight[`${join.alias}.${k}`] = rightRow[k];
          if (!join.subquery) prefixedRight[`${join.table}.${k}`] = rightRow[k];
        }

        const combined = { ...leftRow, ...prefixedRight };
        const lVal = resolveCol(leftRef, combined, aliasMap);
        const rVal = resolveCol(rightRef, combined, aliasMap);

        if (lVal !== null && lVal !== undefined && rVal !== null && rVal !== undefined &&
            String(lVal).trim().toLowerCase() === String(rVal).trim().toLowerCase()) {
          merged.push(combined);
          matched = true;
        }
      }
      if (!matched && join.type.includes('LEFT')) {
        const nullRight = {};
        for (const k of jRows.columns) {
          nullRight[`${join.alias}.${k}`] = null;
        }
        merged.push({ ...leftRow, ...nullRight });
      }
    }
    rows = merged;
  }

  return rows;
}

// Extract the first balanced parenthesized subquery from a string starting at pos
function extractSubquery(str, startPos) {
  let depth = 0, i = startPos;
  while (i < str.length) {
    if (str[i] === '(') depth++;
    else if (str[i] === ')') { depth--; if (depth === 0) return str.slice(startPos, i + 1); }
    i++;
  }
  return null;
}

// Resolve all scalar subqueries in a WHERE condition string before evaluation
function resolveSubqueries(condition) {
  let result = '';
  let i = 0;
  while (i < condition.length) {
    // Look for (SELECT ...
    const parenIdx = condition.indexOf('(', i);
    if (parenIdx === -1) { result += condition.slice(i); break; }
    result += condition.slice(i, parenIdx);
    const block = extractSubquery(condition, parenIdx);
    if (block && /^\(\s*SELECT\s/i.test(block)) {
      const innerSql = block.slice(1, -1).trim(); // strip outer parens
      try {
        const subResult = executeOnUploadedTables(innerSql);
        const val = subResult.data.length > 0 ? Object.values(subResult.data[0])[0] : null;
        result += (typeof val === 'string') ? `'${val}'` : String(val ?? 'NULL');
      } catch (e) {
        console.error('Subquery error:', e.message);
        result += 'NULL';
      }
      i = parenIdx + block.length;
    } else {
      result += '(';
      i = parenIdx + 1;
    }
  }
  return result;
}
function evalAggregate(expr, rows, aliasMap) {
  const m = expr.match(/^(COUNT|SUM|AVG|MAX|MIN)\s*\(\s*([\s\S]+?)\s*\)$/i);
  if (!m) return null;
  const fn = m[1].toUpperCase();
  const innerExpr = m[2].trim();

  if (fn === 'COUNT') {
    if (innerExpr === '*') return rows.length;
    return rows.filter(r => {
      const v = evalExpr(innerExpr, r, aliasMap);
      return v !== null && v !== undefined && !isNaN(v);
    }).length;
  }

  // Evaluate the inner expression (can be col, col*col, col+col, etc.) for each row
  const vals = rows.map(r => {
    const v = evalExpr(innerExpr, r, aliasMap);
    return parseFloat(v);
  }).filter(v => !isNaN(v));

  if (vals.length === 0) return null;
  if (fn === 'SUM') return Math.round(vals.reduce((a, b) => a + b, 0) * 10000) / 10000;
  if (fn === 'AVG') return Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10000) / 10000;
  if (fn === 'MAX') return Math.max(...vals);
  if (fn === 'MIN') return Math.min(...vals);
  return null;
}

// Evaluate arithmetic expressions like (col1 * 1.0) / (col2 + col3) * 100
function evalExpr(expr, row, aliasMap) {
  expr = expr.trim().replace(/^[`"']|[`"']$/g, '');
  if (!isNaN(expr) && expr !== '') return parseFloat(expr);

  // Simple column reference (no operators outside parens)
  if (/^[`"']?[\w.]+[`"']?$/.test(expr)) {
    const val = resolveCol(stripQuotes(expr), row, aliasMap);
    return (val !== undefined && val !== null) ? parseFloat(val) : NaN;
  }

  // Replace table.col and bare col references with numeric values
  // Match dotted identifiers first (e.g. p.Opening_Stock), then bare identifiers
  let js = expr.replace(/([a-zA-Z_][a-zA-Z0-9_]*)\.([a-zA-Z_][a-zA-Z0-9_]*)/g, (match, alias, col) => {
    if (/^(AND|OR|NOT|NULL|TRUE|FALSE|AS|FROM|WHERE|SELECT|JOIN|ON)$/i.test(alias)) return match;
    const val = resolveCol(`${alias}.${col}`, row, aliasMap);
    const num = parseFloat(val);
    return !isNaN(num) ? num : 0;
  });

  // Then replace remaining bare identifiers
  js = js.replace(/\b([a-zA-Z_][a-zA-Z0-9_]*)\b/g, (match) => {
    if (/^(AND|OR|NOT|NULL|TRUE|FALSE|AS|FROM|WHERE|SELECT|JOIN|ON|ROUND|CAST|e|E)$/i.test(match)) return '0';
    if (!isNaN(match)) return match; // already a number
    const val = resolveCol(match, row, aliasMap);
    const num = parseFloat(val);
    return !isNaN(num) ? num : 0;
  });

  try {
    if (/^[\d\s\+\-\*\/\.\(\)]+$/.test(js)) {
      // eslint-disable-next-line no-new-func
      const result = Function('"use strict"; return (' + js + ')')();
      return isFinite(result) ? Math.round(result * 10000) / 10000 : NaN;
    }
  } catch (e) { /* fall through */ }
  return NaN;
}


function executeOnUploadedTables(sql) {
  const sqlUpper = sql.trim().toUpperCase();
  if (!sqlUpper.startsWith('SELECT')) return applyMutationSQL(sql);

  // ── Parse SELECT columns ──────────────────────────────────────────────────
  const selectMatch = sql.match(/SELECT\s+([\s\S]+?)\s+FROM\s/i);
  if (!selectMatch) throw new Error('Invalid SELECT syntax');
  let selectClause = selectMatch[1].trim();

  // Handle DISTINCT
  const isDistinct = /^DISTINCT\s+/i.test(selectClause);
  if (isDistinct) selectClause = selectClause.replace(/^DISTINCT\s+/i, '').trim();

  // ── Parse FROM + JOINs ───────────────────────────────────────────────────
  const fromMatch = sql.match(/FROM\s+([\s\S]+?)(?=\s+WHERE|\s+GROUP\s+BY|\s+ORDER\s+BY|\s+LIMIT|$)/i);
  if (!fromMatch) throw new Error('Could not parse FROM clause');
  const fromClause = fromMatch[1].trim();

  const { baseTable, baseAlias, baseSubquery, joins } = parseFrom(fromClause);

  // Build alias map: alias -> tableName
  const aliasMap = { [baseAlias]: baseTable };
  joins.forEach(j => { aliasMap[j.alias] = j.table; });

  // ── Perform JOINs ────────────────────────────────────────────────────────
  let rows = performJoins(baseTable, baseAlias, joins, aliasMap, baseSubquery);

  // ── WHERE ─────────────────────────────────────────────────────────────────
  const whereMatch = sql.match(/WHERE\s+([\s\S]+?)(?=\s+GROUP\s+BY|\s+ORDER\s+BY|\s+LIMIT|$)/i);
  if (whereMatch) {
    const whereCond = whereMatch[1].trim();
    // Handle NOT EXISTS (subquery)
    if (/NOT\s+EXISTS\s*\(/i.test(whereCond)) {
      rows = rows.filter(row => {
        const subMatch = whereCond.match(/NOT\s+EXISTS\s*\(\s*(SELECT[\s\S]+?)\s*\)/i);
        if (!subMatch) return true;
        // Replace correlated references in subquery
        let subSql = subMatch[1];
        // Replace outer table column refs like e.dept_id with actual value
        subSql = subSql.replace(/\b(\w+)\.(\w+)\b/g, (m, alias, col) => {
          const val = resolveCol(`${alias}.${col}`, row, aliasMap);
          if (val !== undefined && val !== null) return typeof val === 'string' ? `'${val}'` : val;
          return m;
        });
        try {
          const subResult = executeOnUploadedTables(subSql);
          return subResult.data.length === 0;
        } catch { return true; }
      });
    } else {
      rows = rows.filter(row => evaluateCondition(whereCond, row, aliasMap));
    }
  }

  // ── Detect if SELECT has any aggregate functions ──────────────────────────
  const hasAggregate = /\b(COUNT|SUM|AVG|MAX|MIN)\s*\(/i.test(selectClause);
  const groupMatch = sql.match(/GROUP\s+BY\s+([\s\S]+?)(?=\s+HAVING|\s+ORDER\s+BY|\s+LIMIT|$)/i);

  // ── GROUP BY ──────────────────────────────────────────────────────────────
  if (groupMatch) {
    const groupCols = groupMatch[1].split(',').map(c => stripQuotes(c.trim()));
    const groups = {};
    rows.forEach(row => {
      const key = groupCols.map(c => String(resolveCol(c, row, aliasMap) ?? '')).join('|');
      if (!groups[key]) groups[key] = { rows: [], sample: row };
      groups[key].rows.push(row);
    });
    rows = Object.values(groups).map(g => {
      const out = { ...g.sample, __groupRows: g.rows };
      return out;
    });
  } else if (hasAggregate) {
    // No GROUP BY but has aggregates — treat all rows as one group
    if (rows.length === 0) return { columns: [], data: [] };
    rows = [{ ...rows[0], __groupRows: rows }];
  }

  // ── ORDER BY ──────────────────────────────────────────────────────────────
  const orderMatch = sql.match(/ORDER\s+BY\s+([\s\S]+?)(?=\s+LIMIT|$)/i);
  if (orderMatch) {
    const parts = orderMatch[1].split(',').map(p => {
      const t = p.trim().split(/\s+/);
      return { col: stripQuotes(t[0]), dir: (t[1] || 'ASC').toUpperCase() };
    });
    rows.sort((a, b) => {
      for (const { col, dir } of parts) {
        const av = resolveCol(col, a, aliasMap) ?? evalExpr(col, a, aliasMap) ?? '';
        const bv = resolveCol(col, b, aliasMap) ?? evalExpr(col, b, aliasMap) ?? '';
        const an = parseFloat(av), bn = parseFloat(bv);
        const cmp = (!isNaN(an) && !isNaN(bn)) ? an - bn : String(av).localeCompare(String(bv));
        if (cmp !== 0) return dir === 'ASC' ? cmp : -cmp;
      }
      return 0;
    });
  }

  // ── LIMIT / OFFSET ────────────────────────────────────────────────────────
  const limitMatch = sql.match(/LIMIT\s+(\d+)(?:\s+OFFSET\s+(\d+))?/i);
  if (limitMatch) {
    const offset = limitMatch[2] ? parseInt(limitMatch[2]) : 0;
    const limit = parseInt(limitMatch[1]);
    rows = rows.slice(offset, offset + limit);
  }

  // ── PROJECT SELECT columns ────────────────────────────────────────────────
  if (selectClause === '*') {
    const allCols = [...new Set(rows.flatMap(r => Object.keys(r).filter(k => k !== '__groupRows')))];
    const flatCols = allCols.map(k => k.includes('.') ? k.split('.').pop() : k);
    let projRows = rows.map(r => {
      const out = {};
      allCols.forEach((k, i) => { out[flatCols[i]] = r[k]; });
      return out;
    });
    if (isDistinct) projRows = deduplicateRows(projRows);
    return { columns: [...new Set(flatCols)], data: projRows };
  }

  // Parse individual SELECT expressions: "table.col AS alias", "AGG(col) AS alias", "col"
  const selectExprs = selectClause.split(',').map(e => {
    e = e.trim();
    const asMatch = e.match(/^([\s\S]+?)\s+AS\s+([`"']?[\w\s]+[`"']?)$/i);
    const expr = asMatch ? asMatch[1].trim() : e;
    const alias = asMatch ? stripQuotes(asMatch[2]) : stripQuotes(e.replace(/[`"']/g, '').split('.').pop());
    return { expr, alias };
  });

  const outputCols = selectExprs.map(s => s.alias);
  const projRows = rows.map(row => {
    const out = {};
    selectExprs.forEach(({ expr, alias }) => {
      // Scalar subquery in SELECT?
      const subMatch = expr.match(/^\(\s*(SELECT\s+[\s\S]+)\s*\)$/i);
      if (subMatch) {
        try {
          const subResult = executeOnUploadedTables(subMatch[1].trim());
          out[alias] = subResult.data.length > 0 ? Object.values(subResult.data[0])[0] : null;
        } catch { out[alias] = null; }
        return;
      }

      // Check if expression contains an aggregate function
      const hasAgg = /\b(COUNT|SUM|AVG|MAX|MIN)\s*\(/i.test(expr);
      if (hasAgg) {
        // Try pure aggregate first: SUM(col), AVG(col*col2), etc.
        const pureAgg = evalAggregate(expr, row.__groupRows || [row], aliasMap);
        if (pureAgg !== null) {
          out[alias] = pureAgg;
          return;
        }

        // Mixed: AGG(...) * col or AGG(...) + col
        // Strategy: for each row in group, evaluate the full expression with AGG replaced by its per-row inner value
        // e.g. SUM(a + b) * c → SUM of (a + b) * c per row
        const groupRows = row.__groupRows || [row];
        let mixedTotal = null;

        // Replace AGG(inner) with per-row inner value, multiply by outer factor per row, then sum
        const aggMatch = expr.match(/^(COUNT|SUM|AVG|MAX|MIN)\s*\(([^)]*(?:\([^)]*\)[^)]*)*)\)\s*([\+\-\*\/][\s\S]+)?$/i);
        if (aggMatch) {
          const fn = aggMatch[1].toUpperCase();
          const innerExpr = aggMatch[2];
          const outerPart = aggMatch[3] ? aggMatch[3].trim() : null;

          if (outerPart) {
            // Compute per-row: innerVal outerOp outerColVal, then aggregate
            const perRowVals = groupRows.map(r => {
              const innerVal = evalExpr(innerExpr, r, aliasMap);
              const outerVal = evalExpr(outerPart.replace(/^[\+\-\*\/]\s*/, ''), r, aliasMap);
              const op = outerPart[0];
              if (isNaN(innerVal) || isNaN(outerVal)) return NaN;
              if (op === '*') return innerVal * outerVal;
              if (op === '/') return outerVal !== 0 ? innerVal / outerVal : NaN;
              if (op === '+') return innerVal + outerVal;
              if (op === '-') return innerVal - outerVal;
              return NaN;
            }).filter(v => !isNaN(v));

            if (fn === 'SUM') mixedTotal = perRowVals.reduce((a, b) => a + b, 0);
            else if (fn === 'AVG') mixedTotal = perRowVals.length ? perRowVals.reduce((a, b) => a + b, 0) / perRowVals.length : null;
            else if (fn === 'MAX') mixedTotal = Math.max(...perRowVals);
            else if (fn === 'MIN') mixedTotal = Math.min(...perRowVals);
            else if (fn === 'COUNT') mixedTotal = perRowVals.length;
          } else {
            mixedTotal = evalAggregate(`${fn}(${innerExpr})`, groupRows, aliasMap);
          }
        }

        if (mixedTotal !== null) {
          out[alias] = Math.round(mixedTotal * 10000) / 10000;
          return;
        }

        // Last resort: replace AGG with computed value then eval remaining arithmetic
        let fallbackExpr = expr.replace(/(COUNT|SUM|AVG|MAX|MIN)\s*\(([^)]*(?:\([^)]*\)[^)]*)*)\)/gi, (match) => {
          const aggVal = evalAggregate(match, row.__groupRows || [row], aliasMap);
          return aggVal !== null ? aggVal : 0;
        });
        const fallbackVal = evalExpr(fallbackExpr, row, aliasMap);
        out[alias] = !isNaN(fallbackVal) ? Math.round(fallbackVal * 10000) / 10000 : null;
        return;
      }

      // Plain arithmetic or column reference
      const exprVal = evalExpr(expr, row, aliasMap);
      if (!isNaN(exprVal) && expr.match(/[\+\-\*\/\(\)]/)) {
        out[alias] = exprVal;
      } else {
        out[alias] = resolveCol(expr, row, aliasMap) ?? null;
      }
    });
    return out;
  });

  return { columns: outputCols, data: isDistinct ? deduplicateRows(projRows) : projRows };
}

function deduplicateRows(rows) {
  const seen = new Set();
  return rows.filter(row => {
    const key = JSON.stringify(row);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function applyMutationSQL(sql) {
  const sqlTrim = sql.trim();
  // INSERT
  const insertMatch = sqlTrim.match(/INSERT INTO\s+([`"]?[\w]+[`"]?)\s*\(([^)]+)\)\s*VALUES\s*\(([^)]+)\)/i);
  if (insertMatch) {
    const tableName = insertMatch[1].replace(/[`"]/g, '');
    const cols = insertMatch[2].split(',').map(c => c.trim().replace(/[`"]/g, ''));
    const vals = insertMatch[3].split(',').map(v => v.trim().replace(/^['"]|['"]$/g, ''));
    if (!uploadedTables[tableName]) throw new Error(`Table "${tableName}" not found`);
    const newRow = {};
    cols.forEach((c, i) => { newRow[c] = isNaN(vals[i]) ? vals[i] : parseFloat(vals[i]); });
    uploadedTables[tableName].rows.push(newRow);
    return { columns: [], data: [], message: 'Row inserted successfully', rowsAffected: 1 };
  }
  // UPDATE
  const updateMatch = sqlTrim.match(/UPDATE\s+([`"]?[\w]+[`"]?)\s+SET\s+([\s\S]+?)\s+WHERE\s+([\s\S]+)/i);
  if (updateMatch) {
    const tableName = updateMatch[1].replace(/[`"]/g, '');
    if (!uploadedTables[tableName]) throw new Error(`Table "${tableName}" not found`);
    const setParts = updateMatch[2].split(',').map(s => s.trim());
    const updates = {};
    setParts.forEach(part => {
      const [k, v] = part.split('=').map(x => x.trim().replace(/[`"]/g, '').replace(/^['"]|['"]$/g, ''));
      updates[k] = isNaN(v) ? v : parseFloat(v);
    });
    let count = 0;
    uploadedTables[tableName].rows = uploadedTables[tableName].rows.map(row => {
      if (evaluateWhere(updateMatch[3], row)) { count++; return { ...row, ...updates }; }
      return row;
    });
    return { columns: [], data: [], message: `${count} row(s) updated`, rowsAffected: count };
  }
  // DELETE
  const deleteMatch = sqlTrim.match(/DELETE FROM\s+([`"]?[\w]+[`"]?)\s+WHERE\s+([\s\S]+)/i);
  if (deleteMatch) {
    const tableName = deleteMatch[1].replace(/[`"]/g, '');
    if (!uploadedTables[tableName]) throw new Error(`Table "${tableName}" not found`);
    const before = uploadedTables[tableName].rows.length;
    uploadedTables[tableName].rows = uploadedTables[tableName].rows.filter(row => !evaluateWhere(deleteMatch[2], row));
    const count = before - uploadedTables[tableName].rows.length;
    return { columns: [], data: [], message: `${count} row(s) deleted`, rowsAffected: count };
  }
  throw new Error('Unsupported SQL operation');
}

// Query uploaded data with RBAC
app.post('/api/query-uploaded', authenticateToken, async (req, res) => {
  const { question } = req.body;

  if (Object.keys(uploadedTables).length === 0) {
    return res.status(400).json({ error: 'No data uploaded' });
  }

  const apiKey = process.env.GROQ_API_KEY;

  // Build schema description
  let schemaDescription = '';
  Object.keys(uploadedTables).forEach(tableName => {
    const table = uploadedTables[tableName];
    schemaDescription += `\nTable: ${tableName}\n`;
    schemaDescription += table.columns.map(col => `- ${col} (${table.schema[col]})`).join('\n');
  });

  const prompt = `Generate SQL query for: ${question}\n\nSchema:${schemaDescription}\n\nReturn format:\nSQL:\n<query>\n\nExplanation:\n<explanation>`;

  try {
    const response = await axios.post(
      'https://api.groq.com/openai/v1/chat/completions',
      {
        model: 'llama-3.3-70b-versatile',
        messages: [
          { role: 'system', content: 'You are a SQL expert. Generate SQL queries based on the schema provided.' },
          { role: 'user', content: prompt }
        ],
        temperature: 0.2,
        max_tokens: 400
      },
      { headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json' } }
    );

    let content = response.data.choices[0].message.content.trim();
    const sqlMatch = content.match(/SQL:\s*([\s\S]*?)(?=Explanation:|$)/i);
    const explMatch = content.match(/Explanation:\s*([\s\S]*?)$/i);
    let sql = sqlMatch ? sqlMatch[1].trim().replace(/```sql/g, '').replace(/```/g, '').trim().replace(/;$/, '') : '';
    sql = sql.replace(/\n/g, ' ').replace(/\s+/g, ' ').trim();
    const explanation = explMatch ? explMatch[1].trim() : '';

    // RBAC check
    const sqlUpper = sql.toUpperCase().trim();
    const queryType = sqlUpper.startsWith('SELECT') ? 'SELECT'
      : sqlUpper.startsWith('INSERT') ? 'INSERT'
      : sqlUpper.startsWith('UPDATE') ? 'UPDATE'
      : sqlUpper.startsWith('DELETE') ? 'DELETE'
      : sqlUpper.startsWith('DROP') ? 'DROP'
      : 'OTHER';

    const allowedForUser = ['SELECT'];
    const allowedForAdmin = ['SELECT', 'INSERT', 'UPDATE', 'DELETE'];

    if (queryType === 'DROP' || (req.user.role !== 'admin' && !allowedForUser.includes(queryType))) {
      await logQueryToDB(req.user.id, req.user.username, req.user.role, question, sql, queryType, 'blocked');
      return res.json({
        sql,
        explanation,
        blocked: true,
        queryType,
        message: `${queryType} queries are not allowed for your role (${req.user.role}).`,
        note: 'This SQL was generated for educational purposes. Only admins can execute write operations.'
      });
    }

    if (req.user.role === 'admin' && !allowedForAdmin.includes(queryType)) {
      await logQueryToDB(req.user.id, req.user.username, req.user.role, question, sql, queryType, 'blocked');
      return res.json({
        sql, explanation, blocked: true, queryType,
        message: `${queryType} queries are not permitted.`,
        note: 'DROP and ALTER operations are disabled for safety.'
      });
    }

    console.log(`✅ Generated SQL for ${req.user.username}: ${sql}`);
    await logQueryToDB(req.user.id, req.user.username, req.user.role, question, sql, queryType, 'executed');
    res.json({ sql, explanation, blocked: false, queryType });
  } catch (error) {
    console.error('Query generation error:', error.response?.data || error.message);
    res.status(500).json({ error: 'Failed to generate SQL' });
  }
});

// Execute SQL on uploaded data (server-side execution)
app.post('/api/execute-uploaded', authenticateToken, (req, res) => {
  const { sql } = req.body;
  if (!sql) return res.status(400).json({ error: 'SQL is required' });

  // RBAC check
  const sqlUpper = sql.trim().toUpperCase();
  const queryType = sqlUpper.startsWith('SELECT') ? 'SELECT'
    : sqlUpper.startsWith('INSERT') ? 'INSERT'
    : sqlUpper.startsWith('UPDATE') ? 'UPDATE'
    : sqlUpper.startsWith('DELETE') ? 'DELETE'
    : 'OTHER';

  if (req.user.role !== 'admin' && queryType !== 'SELECT') {
    return res.json({
      blocked: true,
      queryType,
      message: `${queryType} queries are not allowed for your role.`
    });
  }

  try {
    const result = executeOnUploadedTables(sql);
    console.log(`✅ Executed SQL for ${req.user.username}: ${sql}`);
    console.log(`   → ${result.data.length} rows, columns: ${result.columns.join(', ')}`);
    res.json({ success: true, columns: result.columns, data: result.data, message: result.message, rowsAffected: result.rowsAffected });
  } catch (err) {
    console.error('❌ Execution error:', err.message);
    console.error('   SQL was:', sql);
    res.status(400).json({ error: err.message });
  }
});

// Generate SQL for default tables (used by TryNow page)
app.post('/api/generate-sql', authenticateToken, async (req, res) => {
  const { question } = req.body;
  if (!question) return res.status(400).json({ error: 'Question is required' });

  const apiKey = process.env.GROQ_API_KEY;

  const systemPrompt = `You are an expert SQL query generator for a database with these tables:

Table: employees
  - emp_id (number) — e.g. 101, 102, 103, 104, 105
  - emp_name (string) — e.g. Rahul, Anjali, Priya, Amit, Neha
  - salary (number) — e.g. 60000, 55000, 70000, 45000, 80000
  - dept_id (number) — e.g. 1, 2, 3

Table: departments
  - dept_id (number) — e.g. 1, 2, 3
  - dept_name (string) — e.g. IT, HR, Finance

Sample data:
employees: (101,Rahul,60000,1),(102,Anjali,55000,2),(103,Priya,70000,1),(104,Amit,45000,3),(105,Neha,80000,1)
departments: (1,IT),(2,HR),(3,Finance)

RULES:
1. Use exact column names: emp_id, emp_name, salary, dept_id, dept_name
2. JOIN employees and departments ON employees.dept_id = departments.dept_id
3. For self-joins use aliases: FROM employees e1 JOIN employees e2 ON e1.dept_id = e2.dept_id
4. For Nth highest salary: SELECT * FROM employees ORDER BY salary DESC LIMIT 1 OFFSET N-1
5. For minimum/maximum per group: use subquery WHERE salary = (SELECT MIN/MAX(salary) FROM employees WHERE dept_id = e.dept_id)
6. For BETWEEN: WHERE salary BETWEEN 50000 AND 75000
7. For departments with NO employees: use LEFT JOIN ... WHERE employees.emp_id IS NULL
8. For departments where at least one employee meets condition: use EXISTS or DISTINCT with JOIN
9. Subqueries are fully supported
10. Return ONLY the SQL and explanation — no markdown, no extra text

OUTPUT FORMAT (strictly):
SQL:
<query>

Explanation:
<one sentence>`;

  try {
    const response = await axios.post(
      'https://api.groq.com/openai/v1/chat/completions',
      {
        model: 'llama-3.3-70b-versatile',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: `Question: ${question}` }
        ],
        temperature: 0.1,
        max_tokens: 500
      },
      { headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json' } }
    );

    let content = response.data.choices[0].message.content.trim();
    const sqlMatch = content.match(/SQL:\s*([\s\S]*?)(?=Explanation:|$)/i);
    const explMatch = content.match(/Explanation:\s*([\s\S]*?)$/i);
    let sql = sqlMatch ? sqlMatch[1].trim().replace(/```sql/gi, '').replace(/```/g, '').trim().replace(/;$/, '') : '';
    sql = sql.replace(/\n/g, ' ').replace(/\s+/g, ' ').trim();
    const explanation = explMatch ? explMatch[1].trim() : '';

    if (!sql) return res.status(400).json({ error: 'Could not generate SQL query. Please rephrase your question.' });

    console.log(`✅ Generated SQL (TryNow) for ${req.user.username}: ${sql}`);
    await logQueryToDB(req.user.id, req.user.username, req.user.role, question, sql, 'SELECT', 'executed');
    res.json({ sql, explanation });
  } catch (error) {
    console.error('generate-sql error:', error.response?.data || error.message);
    res.status(500).json({ error: 'Failed to generate SQL. Check GROQ_API_KEY.' });
  }
});

// Execute query on default in-memory tables (used by TryNow page)
app.post('/api/execute-query', authenticateToken, (req, res) => {
  const { sql } = req.body;
  if (!sql) return res.status(400).json({ error: 'SQL is required' });

  const sqlUpper = sql.trim().toUpperCase();
  const queryType = sqlUpper.startsWith('SELECT') ? 'SELECT'
    : sqlUpper.startsWith('INSERT') ? 'INSERT'
    : sqlUpper.startsWith('UPDATE') ? 'UPDATE'
    : sqlUpper.startsWith('DELETE') ? 'DELETE' : 'OTHER';

  if (req.user.role !== 'admin' && queryType !== 'SELECT') {
    return res.json({ blocked: true, queryType, message: `${queryType} queries require admin role.` });
  }

  // Default tables for TryNow
  const defaultTables = {
    employees: {
      columns: ['emp_id', 'emp_name', 'salary', 'dept_id'],
      rows: [
        { emp_id: 101, emp_name: 'Rahul', salary: 60000, dept_id: 1 },
        { emp_id: 102, emp_name: 'Anjali', salary: 55000, dept_id: 2 },
        { emp_id: 103, emp_name: 'Priya', salary: 70000, dept_id: 1 },
        { emp_id: 104, emp_name: 'Amit', salary: 45000, dept_id: 3 },
        { emp_id: 105, emp_name: 'Neha', salary: 80000, dept_id: 1 },
      ],
      schema: { emp_id: 'number', emp_name: 'string', salary: 'number', dept_id: 'number' }
    },
    departments: {
      columns: ['dept_id', 'dept_name'],
      rows: [
        { dept_id: 1, dept_name: 'IT' },
        { dept_id: 2, dept_name: 'HR' },
        { dept_id: 3, dept_name: 'Finance' },
      ],
      schema: { dept_id: 'number', dept_name: 'string' }
    }
  };

  // Temporarily merge default tables into uploadedTables for execution
  const backup = { ...uploadedTables };
  Object.assign(uploadedTables, defaultTables);

  try {
    const result = executeOnUploadedTables(sql);
    console.log(`✅ TryNow executed for ${req.user.username}: ${sql} → ${result.data?.length ?? 0} rows`);
    res.json({ success: true, columns: result.columns, data: result.data, message: result.message, rowsAffected: result.rowsAffected });
  } catch (err) {
    console.error('❌ TryNow execution error:', err.message);
    res.status(400).json({ error: err.message });
  } finally {
    // Restore uploadedTables — remove default tables we added
    Object.keys(defaultTables).forEach(k => { if (!backup[k]) delete uploadedTables[k]; });
  }
});

// Get all users (admin only) - supports both /api/users and /api/admin/users
const getAllUsers = async (req, res) => {
  try {
    const [users] = await db.query(
      'SELECT id, username, email, role, is_active, created_at as createdAt, last_login FROM users ORDER BY created_at DESC'
    );
    res.json({ success: true, users });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch users' });
  }
};

app.get('/api/users', authenticateToken, requireAdmin, getAllUsers);
app.get('/api/admin/users', authenticateToken, requireAdmin, getAllUsers);

// Create user (admin only)
app.post('/api/users', authenticateToken, requireAdmin, async (req, res) => {
  const { username, password, role = 'user' } = req.body;
  if (!username || !password) return res.status(400).json({ error: 'Username and password required' });
  try {
    const bcrypt = require('bcryptjs');
    const hash = bcrypt.hashSync(password, 10);
    await db.query(
      'INSERT INTO users (username, password_hash, role, is_active, created_at) VALUES (?, ?, ?, TRUE, ?)',
      [username, hash, role, new Date().toISOString()]
    );
    res.json({ success: true, message: `User "${username}" created` });
  } catch (error) {
    if (error.message && error.message.includes('UNIQUE')) {
      return res.status(400).json({ error: 'Username already exists' });
    }
    res.status(500).json({ error: 'Failed to create user' });
  }
});

// Update user role (admin only)
app.put('/api/users/:id', authenticateToken, requireAdmin, async (req, res) => {
  const { role } = req.body;
  const { id } = req.params;
  try {
    await db.query('UPDATE users SET role = ? WHERE id = ?', [role, id]);
    res.json({ success: true, message: 'User role updated' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to update user' });
  }
});

// Delete user (admin only)
app.delete('/api/users/:id', authenticateToken, requireAdmin, async (req, res) => {
  const { id } = req.params;
  if (parseInt(id) === req.user.id) return res.status(400).json({ error: 'Cannot delete your own account' });
  try {
    await db.query('DELETE FROM users WHERE id = ?', [id]);
    res.json({ success: true, message: 'User deleted' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete user' });
  }
});

// Reset user password (admin only)
app.post('/api/users/:id/reset-password', authenticateToken, requireAdmin, async (req, res) => {
  const { newPassword } = req.body;
  const { id } = req.params;
  if (!newPassword || newPassword.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' });
  try {
    const bcrypt = require('bcryptjs');
    const hash = bcrypt.hashSync(newPassword, 10);
    await db.query('UPDATE users SET password_hash = ? WHERE id = ?', [hash, id]);
    res.json({ success: true, message: 'Password reset successfully' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to reset password' });
  }
});

// Get all query logs (admin only)
app.get('/api/admin/logs', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { limit = 100 } = req.query;
    const [logs] = await db.query(
      'SELECT * FROM query_logs ORDER BY created_at DESC LIMIT ?',
      [parseInt(limit)]
    );
    res.json({ success: true, logs });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch logs' });
  }
});

// ============================================================================
// HEALTH CHECK
// ============================================================================

app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    rbac: 'enabled',
    database: 'sqlite'
  });
});

// ============================================================================
// START SERVER
// ============================================================================

app.listen(PORT, () => {
  console.log(`\n✅ Server running on http://localhost:${PORT}`);
  console.log(`\n📋 Default Admin Credentials:`);
  console.log(`   Username: admin`);
  console.log(`   Password: Admin@123`);
  console.log(`   ⚠️  Change this password immediately!\n`);
  console.log(`🔐 RBAC Features:`);
  console.log(`   - JWT Authentication`);
  console.log(`   - Role-based permissions (Admin/User)`);
  console.log(`   - Query logging and audit trails`);
  console.log(`   - Blocked query tracking\n`);
});

// Graceful shutdown
process.on('SIGINT', () => {
  console.log('\n🛑 Shutting down server...');
  db.closeDatabase();
  process.exit(0);
});
