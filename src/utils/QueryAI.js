import axios from 'axios';

// Mock database
const employees = [
  { emp_id: 101, emp_name: 'Rahul', salary: 60000, dept_id: 1 },
  { emp_id: 102, emp_name: 'Anjali', salary: 55000, dept_id: 2 },
  { emp_id: 103, emp_name: 'Priya', salary: 70000, dept_id: 1 },
  { emp_id: 104, emp_name: 'Amit', salary: 45000, dept_id: 3 },
  { emp_id: 105, emp_name: 'Neha', salary: 80000, dept_id: 1 },
];

const departments = [
  { dept_id: 1, dept_name: 'IT' },
  { dept_id: 2, dept_name: 'HR' },
  { dept_id: 3, dept_name: 'Finance' },
];

class QueryAI {
  // Cache for storing query results
  static queryCache = new Map();
  static CACHE_EXPIRY = 5 * 60 * 1000; // 5 minutes

  // Clear cache manually if needed
  static clearCache() {
    this.queryCache.clear();
    console.log('🗑️ Query cache cleared');
  }

  // Get cache stats
  static getCacheStats() {
    return {
      size: this.queryCache.size,
      entries: Array.from(this.queryCache.keys())
    };
  }

  static async processQuery(question) {
    const q = question.toLowerCase().trim();

    // Check if unrelated to database
    if (!this.isDatabaseRelated(q)) {
      return { error: 'Please ask a question related to the database.' };
    }

    try {
      const result = await this.generateSQLWithGroq(question);

      if (!result || !result.sql) {
        return { error: 'Could not generate SQL query. Please rephrase your question.' };
      }

      const { sql, explanation } = result;

      if (!this.validateSQL(sql)) {
        return { error: 'Only SELECT, INSERT, UPDATE, and DELETE queries are allowed.' };
      }

      const token = localStorage.getItem('token');
      if (!token) return { error: 'Authentication required.' };

      const execResponse = await axios.post('http://localhost:3001/api/execute-query', { sql }, {
        headers: { 'Authorization': `Bearer ${token}` }
      });

      if (execResponse.data.blocked) {
        return { sql, explanation, blocked: true, error: execResponse.data.message };
      }

      return {
        sql,
        explanation,
        data: execResponse.data.data || [],
        columns: execResponse.data.columns || [],
        message: execResponse.data.message
      };

    } catch (error) {
      console.error('Error processing query:', error);
      if (error.response?.status === 403) {
        return { error: 'Permission denied. Only admin users can execute write queries.' };
      }
      return { error: error.response?.data?.error || 'Failed to process query. Please try again.' };
    }
  }

  static async generateSQLWithGroq(question) {
    console.log('🔵 Attempting to use Groq API via backend...');
    
    try {
      const token = localStorage.getItem('token');
      if (!token) {
        console.error('No auth token found');
        return null;
      }

      console.log('📡 Calling backend API...');
      
      // Add timeout to prevent hanging requests
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 10000); // 10 second timeout
      
      const response = await axios.post('http://localhost:3001/api/generate-sql', {
        question
      }, {
        headers: {
          'Authorization': `Bearer ${token}`
        },
        signal: controller.signal
      });
      
      clearTimeout(timeoutId);
      
      clearTimeout(timeoutId);

      if (response.data.error) {
        console.log('⚠️ API returned error:', response.data.error);
        return null;
      }

      const sql = response.data.sql;
      const explanation = response.data.explanation;
      console.log('✅ Groq generated SQL:', sql);
      console.log('📝 Explanation:', explanation);
      return { sql, explanation };
    } catch (error) {
      // Handle timeout
      if (error.name === 'AbortError' || error.code === 'ECONNABORTED') {
        console.error('⏱️ Request timeout');
        return null;
      }

      console.error('❌ Backend API Error:', error.response?.data || error.message);

      if (error.response?.status === 401 || error.response?.status === 403) {
        // Don't force reload — let App.js interceptor handle session expiry gracefully
        return null;
      }

      return null;
    }
  }

  static async generateSQLWithOpenAI(question) {
    console.log('🔵 Attempting to use OpenAI API via backend...');
    
    try {
      console.log('📡 Calling backend API...');
      const response = await axios.post('/api/generate-sql', {
        question
      });

      const sql = response.data.sql;
      console.log('✅ OpenAI generated SQL:', sql);
      return sql;
    } catch (error) {
      console.error('❌ Backend API Error:', error.response?.data || error.message);
      console.log('⚠️ Falling back to local generation');
      return this.generateSQLFallback(question.toLowerCase());
    }
  }

  static validateSQL(sql) {
    const sqlUpper = sql.toUpperCase().trim();
    
    // Allow SELECT, INSERT, UPDATE, DELETE (RBAC will handle permissions on backend)
    const allowedCommands = ['SELECT', 'INSERT', 'UPDATE', 'DELETE'];
    const startsWithAllowed = allowedCommands.some(cmd => sqlUpper.startsWith(cmd));
    
    if (!startsWithAllowed) {
      return false;
    }
    
    // Block dangerous operations (DROP, ALTER, CREATE, TRUNCATE)
    const dangerousKeywords = ['DROP', 'ALTER', 'CREATE', 'TRUNCATE'];
    for (const keyword of dangerousKeywords) {
      if (sqlUpper.includes(keyword)) {
        return false;
      }
    }
    
    return true;
  }

  static isDatabaseRelated(q) {
    // Block only obvious non-database questions
    const nonDbPatterns = ['weather', 'news', 'sports', 'movie', 'recipe', 'joke', 'poem', 'song'];
    if (nonDbPatterns.some(p => q.includes(p))) return false;
    return true; // Let the AI handle everything else
  }

  static generateSQLFallback(q) {
    console.log('🔄 Generating SQL for:', q);
    
    // === INSERT / UPDATE / DELETE QUERIES (Check first - admin operations) ===
    
    // INSERT into departments
    if ((q.includes('insert') || q.includes('add')) && (q.includes('dept') || q.includes('department'))) {
      const idMatch = q.match(/(?:dept\s*id|id)\s*(?:=|is)?\s*(\d+)/i);
      const nameMatch = q.match(/(?:dept\s*name|name)\s*(?:=|is)?\s*([a-z]+)/i);
      
      if (idMatch && nameMatch) {
        const deptId = idMatch[1];
        const deptName = nameMatch[1].charAt(0).toUpperCase() + nameMatch[1].slice(1).toLowerCase();
        return `INSERT INTO departments (dept_id, dept_name) VALUES (${deptId}, '${deptName}')`;
      }
    }
    
    // INSERT into employees
    if ((q.includes('insert') || q.includes('add')) && q.includes('employee')) {
      const idMatch = q.match(/(?:emp\s*id|id)\s*(?:=|is)?\s*(\d+)/i);
      const nameMatch = q.match(/(?:emp\s*name|name)\s*(?:=|is)?\s*([a-z]+)/i);
      const salaryMatch = q.match(/salary\s*(?:=|is)?\s*(\d+)/i);
      const deptMatch = q.match(/(?:dept\s*id|department)\s*(?:=|is)?\s*(\d+)/i);
      
      if (idMatch && nameMatch && salaryMatch && deptMatch) {
        const empId = idMatch[1];
        const empName = nameMatch[1].charAt(0).toUpperCase() + nameMatch[1].slice(1).toLowerCase();
        const salary = salaryMatch[1];
        const deptId = deptMatch[1];
        return `INSERT INTO employees (emp_id, emp_name, salary, dept_id) VALUES (${empId}, '${empName}', ${salary}, ${deptId})`;
      }
    }
    
    // UPDATE employee salary
    if (q.includes('update') && q.includes('salary')) {
      const nameMatch = q.match(/(?:employee|emp)\s+([a-z]+)/i) || q.match(/for\s+([a-z]+)/i);
      const salaryMatch = q.match(/(?:salary\s*(?:to|=)|set\s*salary\s*(?:to|=))\s*(\d+)/i);
      
      if (nameMatch && salaryMatch) {
        const empName = nameMatch[1].charAt(0).toUpperCase() + nameMatch[1].slice(1).toLowerCase();
        const newSalary = salaryMatch[1];
        return `UPDATE employees SET salary = ${newSalary} WHERE emp_name = '${empName}'`;
      }
    }
    
    // UPDATE department name
    if (q.includes('update') && (q.includes('dept') || q.includes('department'))) {
      const idMatch = q.match(/(?:dept\s*id|id|for\s+dept\s+id)\s*(?:=|is)?\s*(\d+)/i);
      // Match various patterns: "put dept name", "set name to", "name to", "dept name 'value'"
      const nameMatch = q.match(/(?:put\s+dept\s+name|set\s+dept\s+name\s+(?:to|=)|dept\s+name\s+(?:to|=)?)\s*['"']?([a-z]+)['"']?/i) ||
                        q.match(/(?:name\s*(?:to|=))\s*['"']?([a-z]+)['"']?/i);
      
      if (idMatch && nameMatch) {
        const deptId = idMatch[1];
        const newName = nameMatch[1].charAt(0).toUpperCase() + nameMatch[1].slice(1).toLowerCase();
        return `UPDATE departments SET dept_name = '${newName}' WHERE dept_id = ${deptId}`;
      }
    }
    
    // DELETE employee
    if (q.includes('delete') && q.includes('employee')) {
      const nameMatch = q.match(/(?:employee|emp)\s+([a-z]+)/i) || q.match(/named?\s+([a-z]+)/i);
      const idMatch = q.match(/(?:emp\s*id|id)\s*(?:=|is)?\s*(\d+)/i);
      
      if (nameMatch) {
        const empName = nameMatch[1].charAt(0).toUpperCase() + nameMatch[1].slice(1).toLowerCase();
        return `DELETE FROM employees WHERE emp_name = '${empName}'`;
      } else if (idMatch) {
        const empId = idMatch[1];
        return `DELETE FROM employees WHERE emp_id = ${empId}`;
      }
    }
    
    // DELETE department
    if (q.includes('delete') && (q.includes('dept') || q.includes('department'))) {
      const idMatch = q.match(/(?:dept\s*id|id)\s*(?:=|is)?\s*(\d+)/i);
      const nameMatch = q.match(/(?:dept\s*name|name)\s*(?:=|is)?\s*([a-z]+)/i);
      
      if (idMatch) {
        const deptId = idMatch[1];
        return `DELETE FROM departments WHERE dept_id = ${deptId}`;
      } else if (nameMatch) {
        const deptName = nameMatch[1].charAt(0).toUpperCase() + nameMatch[1].slice(1).toLowerCase();
        return `DELETE FROM departments WHERE dept_name = '${deptName}'`;
      }
    }
    
    // === COMPLEX / NESTED QUERIES (Check first - most specific) ===
    
    // Employees earning more than specific person
    const earningMoreThanMatch = q.match(/earning more than (\w+)/i) || q.match(/earn more than (\w+)/i);
    if (earningMoreThanMatch) {
      const name = earningMoreThanMatch[1].charAt(0).toUpperCase() + earningMoreThanMatch[1].slice(1).toLowerCase();
      return `SELECT * FROM employees WHERE salary > (SELECT salary FROM employees WHERE emp_name = '${name}')`;
    }
    
    // Employees in same department as specific person
    if ((q.includes('same department') || q.includes('work in') && q.includes('department as')) && q.match(/\b(rahul|anjali|priya|amit|neha)\b/i)) {
      const nameMatch = q.match(/\b(rahul|anjali|priya|amit|neha)\b/i);
      const name = nameMatch[1].charAt(0).toUpperCase() + nameMatch[1].slice(1).toLowerCase();
      return `SELECT e.* FROM employees e WHERE e.dept_id = (SELECT dept_id FROM employees WHERE emp_name = '${name}') AND e.emp_name != '${name}'`;
    }
    
    // Average salary of specific department
    if (q.includes('average salary') && q.includes('of') && q.match(/\b(it|hr|finance)\b/i)) {
      const deptMatch = q.match(/\b(it|hr|finance)\b/i);
      const dept = deptMatch[1].toUpperCase();
      return `SELECT AVG(e.salary) as avg_salary FROM employees e JOIN departments d ON e.dept_id = d.dept_id WHERE d.dept_name = '${dept}'`;
    }
    
    // Employees earning more than average of specific department (multiple phrasings)
    if ((q.includes('more than average') || q.includes('earning more than') && q.includes('average')) && q.match(/\b(it|hr|finance)\b/i) && (q.includes('of') || q.includes('department'))) {
      const deptMatch = q.match(/\b(it|hr|finance)\b/i);
      const dept = deptMatch[1].toUpperCase();
      return `SELECT e.* FROM employees e WHERE e.salary > (SELECT AVG(salary) FROM employees e2 JOIN departments d2 ON e2.dept_id = d2.dept_id WHERE d2.dept_name = '${dept}')`;
    }
    
    // Departments where at least one employee earns more than X
    if ((q.includes('department') || q.includes('dept')) && q.includes('at least one') && q.includes('earn')) {
      const match = q.match(/(\d+)/);
      if (match) {
        return `SELECT DISTINCT d.dept_name FROM employees e JOIN departments d ON e.dept_id = d.dept_id WHERE e.salary > ${match[1]}`;
      }
    }
    
    // === ADVANCED QUERIES (Aggregation + Conditions) ===
    
    // Departments having more than X employees
    if ((q.includes('department') || q.includes('dept')) && q.includes('having') && q.includes('more than')) {
      const match = q.match(/more than (\d+)/i);
      if (match) {
        return `SELECT d.dept_name, COUNT(*) as employee_count FROM employees e JOIN departments d ON e.dept_id = d.dept_id GROUP BY d.dept_name HAVING COUNT(*) > ${match[1]}`;
      }
    }
    
    // Total salary expense department-wise (SUM by department)
    if ((q.includes('total salary') || q.includes('salary expense')) && (q.includes('department') || q.includes('dept'))) {
      return 'SELECT d.dept_name, SUM(e.salary) as total_salary FROM employees e JOIN departments d ON e.dept_id = d.dept_id GROUP BY d.dept_name';
    }
    
    // === INTERMEDIATE QUERIES (With JOIN) ===
    
    // Employees in specific department with salary condition
    if (q.match(/\b(it|hr|finance)\b/i) && (q.includes('above') || q.includes('more than') || q.includes('>')) && q.match(/(\d+)/)) {
      const deptMatch = q.match(/\b(it|hr|finance)\b/i);
      const dept = deptMatch[1].toUpperCase();
      const salaryMatch = q.match(/(\d+)/);
      return `SELECT e.* FROM employees e JOIN departments d ON e.dept_id = d.dept_id WHERE d.dept_name = '${dept}' AND e.salary > ${salaryMatch[1]}`;
    }
    
    // Show all employees with department names (JOIN)
    if ((q.includes('all employees') || q.includes('employees')) && (q.includes('along with') || q.includes('with their')) && q.includes('department')) {
      return 'SELECT e.emp_id, e.emp_name, e.salary, d.dept_name FROM employees e JOIN departments d ON e.dept_id = d.dept_id';
    }
    
    // === BASIC QUERIES ===
    
    // List employees in ascending/descending order
    if ((q.includes('list') || q.includes('show')) && q.includes('employee') && (q.includes('order') || q.includes('ascending') || q.includes('descending'))) {
      if (q.includes('ascending') || q.includes('asc')) {
        if (q.includes('salary')) {
          return 'SELECT * FROM employees ORDER BY salary ASC';
        } else if (q.includes('name')) {
          return 'SELECT * FROM employees ORDER BY emp_name ASC';
        }
      } else if (q.includes('descending') || q.includes('desc')) {
        if (q.includes('salary')) {
          return 'SELECT * FROM employees ORDER BY salary DESC';
        } else if (q.includes('name')) {
          return 'SELECT * FROM employees ORDER BY emp_name DESC';
        }
      }
    }
    
    // Only employee names (no other columns)
    if ((q.includes('only') || q.includes('just')) && q.includes('name') && q.includes('employee')) {
      return 'SELECT emp_name FROM employees';
    }
    
    // Employee names only (alternative phrasing)
    if (q.includes('employee') && q.includes('name') && !q.includes('id') && !q.includes('salary') && !q.includes('dept')) {
      return 'SELECT emp_name FROM employees';
    }
    
    // Employee with department details (JOIN query) - check first
    if ((q.includes('dept') || q.includes('department')) && q.includes('rahul')) {
      return `SELECT e.emp_id, e.emp_name, e.salary, d.dept_name FROM employees e JOIN departments d ON e.dept_id = d.dept_id WHERE e.emp_name = 'Rahul'`;
    }
    
    if ((q.includes('dept') || q.includes('department')) && q.includes('anjali')) {
      return `SELECT e.emp_id, e.emp_name, e.salary, d.dept_name FROM employees e JOIN departments d ON e.dept_id = d.dept_id WHERE e.emp_name = 'Anjali'`;
    }
    
    if ((q.includes('dept') || q.includes('department')) && q.includes('priya')) {
      return `SELECT e.emp_id, e.emp_name, e.salary, d.dept_name FROM employees e JOIN departments d ON e.dept_id = d.dept_id WHERE e.emp_name = 'Priya'`;
    }
    
    if ((q.includes('dept') || q.includes('department')) && q.includes('amit')) {
      return `SELECT e.emp_id, e.emp_name, e.salary, d.dept_name FROM employees e JOIN departments d ON e.dept_id = d.dept_id WHERE e.emp_name = 'Amit'`;
    }
    
    if ((q.includes('dept') || q.includes('department')) && q.includes('neha')) {
      return `SELECT e.emp_id, e.emp_name, e.salary, d.dept_name FROM employees e JOIN departments d ON e.dept_id = d.dept_id WHERE e.emp_name = 'Neha'`;
    }
    
    // Employee name search - more flexible patterns
    if (q.includes('employee') && (q.includes('name') || q.includes('details'))) {
      const nameMatch = q.match(/\b(rahul|anjali|priya|amit|neha)\b/i);
      if (nameMatch) {
        const name = nameMatch[1].charAt(0).toUpperCase() + nameMatch[1].slice(1).toLowerCase();
        return `SELECT * FROM employees WHERE emp_name = '${name}'`;
      }
      if (q.includes('details') && !nameMatch) {
        return 'SELECT * FROM employees';
      }
    }

    // Display/Show salary of specific employee
    if ((q.includes('salary') || q.includes('display') || q.includes('show')) && (q.includes('of') || q.includes('for'))) {
      const nameMatch = q.match(/\b(rahul|anjali|priya|amit|neha)\b/i);
      if (nameMatch) {
        const name = nameMatch[1].charAt(0).toUpperCase() + nameMatch[1].slice(1).toLowerCase();
        return `SELECT emp_name, salary FROM employees WHERE emp_name = '${name}'`;
      }
    }

    // Second highest salary (check before general highest)
    if (q.includes('second') && (q.includes('highest') || q.includes('maximum')) && q.includes('salary')) {
      return 'SELECT * FROM employees WHERE salary = (SELECT MAX(salary) FROM employees WHERE salary < (SELECT MAX(salary) FROM employees))';
    }

    // Department with highest average salary
    if (q.includes('department') && (q.includes('highest') || q.includes('maximum')) && q.includes('average')) {
      return 'SELECT d.dept_name FROM employees e JOIN departments d ON e.dept_id = d.dept_id GROUP BY d.dept_name HAVING AVG(e.salary) = (SELECT MAX(avg_sal) FROM (SELECT AVG(salary) AS avg_sal FROM employees GROUP BY dept_id) AS t)';
    }

    // Average salary by department
    if (q.includes('average') && q.includes('salary') && (q.includes('department') || q.includes('dept') || q.includes('by department'))) {
      return 'SELECT d.dept_name, AVG(e.salary) as avg_salary FROM employees e JOIN departments d ON e.dept_id = d.dept_id GROUP BY d.dept_name';
    }

    // Average salary overall
    if (q.includes('average') && q.includes('salary') && !q.includes('department')) {
      return 'SELECT AVG(salary) as average_salary FROM employees';
    }

    // Greater than average salary
    if ((q.includes('more than') || q.includes('greater than') || q.includes('above') || q.includes('earn more')) && q.includes('average')) {
      return 'SELECT * FROM employees WHERE salary > (SELECT AVG(salary) FROM employees)';
    }

    // Highest/Maximum salary
    if ((q.includes('highest') || q.includes('maximum') || q.includes('max')) && q.includes('salary')) {
      return 'SELECT * FROM employees WHERE salary = (SELECT MAX(salary) FROM employees)';
    }

    // Lowest/Minimum salary
    if ((q.includes('lowest') || q.includes('minimum') || q.includes('min')) && q.includes('salary')) {
      return 'SELECT * FROM employees WHERE salary = (SELECT MIN(salary) FROM employees)';
    }

    // Salary equals specific value (e.g., "salary is 60000", "whose salary is 60000")
    if (q.includes('salary') && (q.includes(' is ') || q.includes('=') || q.includes('equals'))) {
      const match = q.match(/(?:is|equals|=)\s*(\d+)/);
      if (match) {
        return `SELECT * FROM employees WHERE salary = ${match[1]}`;
      }
    }

    // Salary between two values
    if (q.includes('between') && q.includes('salary')) {
      const match = q.match(/(\d+)\s*(?:and|to)\s*(\d+)/);
      if (match) {
        return `SELECT * FROM employees WHERE salary BETWEEN ${match[1]} AND ${match[2]}`;
      }
    }

    // Less than specific value (includes "earning less than")
    if (q.includes('less than') || q.includes('below') || q.includes('<') || (q.includes('earning') && q.includes('less'))) {
      const match = q.match(/(\d+)/);
      if (match) {
        return `SELECT * FROM employees WHERE salary < ${match[1]}`;
      }
    }

    // Greater than specific value (includes "earning more than")
    if (q.includes('more than') || q.includes('greater than') || q.includes('above') || q.includes('>') || (q.includes('earning') && q.includes('more'))) {
      const match = q.match(/(\d+)/);
      if (match) {
        return `SELECT * FROM employees WHERE salary > ${match[1]}`;
      }
    }

    // Count employees by department
    if ((q.includes('count') || q.includes('how many')) && q.includes('department')) {
      return 'SELECT d.dept_name, COUNT(*) as employee_count FROM employees e JOIN departments d ON e.dept_id = d.dept_id GROUP BY d.dept_name';
    }

    // Count employees total
    if (q.includes('count') || q.includes('how many')) {
      return 'SELECT COUNT(*) as total_employees FROM employees';
    }

    // Employees NOT in specific department (check for "not" keyword first)
    const deptMatchNot = q.match(/\b(it|hr|finance)\b/i);
    if (deptMatchNot && q.includes('employee') && (q.includes('not') || q.includes("isn't") || q.includes("aren't"))) {
      const dept = deptMatchNot[1].toUpperCase();
      return `SELECT e.* FROM employees e JOIN departments d ON e.dept_id = d.dept_id WHERE d.dept_name != '${dept}'`;
    }
    
    // Specific department employees (positive match)
    const deptMatch = q.match(/\b(it|hr|finance)\b/i);
    if (deptMatch && q.includes('employee')) {
      const dept = deptMatch[1].toUpperCase();
      return `SELECT e.* FROM employees e JOIN departments d ON e.dept_id = d.dept_id WHERE d.dept_name = '${dept}'`;
    }

    // Employee name with dept_id or dept_no (just the columns, no join needed)
    if (q.includes('employee') && q.includes('name') && q.includes('dept') && (q.includes('no') || q.includes('id'))) {
      return 'SELECT emp_name, dept_id FROM employees';
    }
    
    // Employee name with department name (requires JOIN)
    if (q.includes('employee') && q.includes('name') && q.includes('department') && q.includes('name')) {
      return 'SELECT e.emp_name, d.dept_name FROM employees e JOIN departments d ON e.dept_id = d.dept_id';
    }

    // Join queries - employees with department names (but not if there's a specific condition)
    if (q.includes('department') && q.includes('employee') && !q.includes('count') && !q.match(/\d+/)) {
      return 'SELECT e.emp_id, e.emp_name, e.salary, d.dept_name FROM employees e JOIN departments d ON e.dept_id = d.dept_id';
    }

    // Show all departments
    if ((q.includes('all') || q.includes('show')) && q.includes('department') && !q.includes('employee')) {
      return 'SELECT * FROM departments';
    }

    // Show all employees (only if no specific conditions) - MUST BE LAST
    if ((q.includes('all') || q.includes('show') || q.includes('list') || q.includes('get') || q.includes('display')) && q.includes('employee') && !q.match(/\d+/) && !q.includes('name') && !q.includes('dept')) {
      return 'SELECT * FROM employees';
    }

    console.log('⚠️ No matching pattern found');
    return null;
  }

  static executeSQL(sql) {
    const sqlLower = sql.toLowerCase();

    // Parse SELECT clause to get requested columns
    const selectMatch = sql.match(/SELECT\s+(.*?)\s+FROM/i);
    let requestedColumns = [];
    let selectAll = false;
    
    if (selectMatch) {
      const selectClause = selectMatch[1].trim();
      if (selectClause === '*') {
        selectAll = true;
      } else {
        // Extract column names (handle aliases and table prefixes)
        requestedColumns = selectClause.split(',').map(col => {
          col = col.trim();
          // Remove table prefix (e.g., e.emp_name -> emp_name)
          if (col.includes('.')) {
            col = col.split('.')[1];
          }
          // Handle aliases (e.g., salary as sal -> salary)
          if (col.toLowerCase().includes(' as ')) {
            const parts = col.split(/\s+as\s+/i);
            return { original: parts[0].trim(), alias: parts[1].trim() };
          }
          return { original: col, alias: col };
        });
      }
    }

    // Parse ORDER BY clause
    let orderByColumn = null;
    let orderByDirection = 'ASC';
    const orderByMatch = sql.match(/ORDER BY\s+(\w+)(?:\s+(ASC|DESC))?/i);
    if (orderByMatch) {
      orderByColumn = orderByMatch[1];
      orderByDirection = orderByMatch[2] ? orderByMatch[2].toUpperCase() : 'ASC';
      console.log(`📊 ORDER BY: ${orderByColumn} ${orderByDirection}`);
    }

    // Parse LIMIT clause
    let limitCount = null;
    const limitMatch = sql.match(/LIMIT\s+(\d+)/i);
    if (limitMatch) {
      limitCount = parseInt(limitMatch[1]);
      console.log(`🔢 LIMIT: ${limitCount}`);
    }

    // Helper function to filter columns in result
    const filterColumns = (data) => {
      if (selectAll || requestedColumns.length === 0) {
        return data;
      }
      return data.map(row => {
        const filtered = {};
        requestedColumns.forEach(col => {
          if (row[col.original] !== undefined) {
            filtered[col.alias] = row[col.original];
          }
        });
        return filtered;
      });
    };

    // Helper function to apply ORDER BY
    const applyOrderBy = (data) => {
      if (!orderByColumn || data.length === 0) {
        return data;
      }
      
      const sorted = [...data].sort((a, b) => {
        const aVal = a[orderByColumn];
        const bVal = b[orderByColumn];
        
        // Handle numeric comparison
        if (typeof aVal === 'number' && typeof bVal === 'number') {
          return orderByDirection === 'ASC' ? aVal - bVal : bVal - aVal;
        }
        
        // Handle string comparison
        const aStr = String(aVal || '').toLowerCase();
        const bStr = String(bVal || '').toLowerCase();
        
        if (orderByDirection === 'ASC') {
          return aStr < bStr ? -1 : aStr > bStr ? 1 : 0;
        } else {
          return bStr < aStr ? -1 : bStr > aStr ? 1 : 0;
        }
      });
      
      console.log(`✅ Sorted ${sorted.length} rows by ${orderByColumn} ${orderByDirection}`);
      return sorted;
    };

    // Helper function to apply LIMIT
    const applyLimit = (data) => {
      if (limitCount === null || limitCount >= data.length) {
        return data;
      }
      console.log(`✂️ Limiting to ${limitCount} rows from ${data.length} total`);
      return data.slice(0, limitCount);
    };

    // INNER JOIN with subquery for max salary per department
    if (sqlLower.includes('inner join') && sqlLower.includes('max(salary)') && sqlLower.includes('group by dept_id')) {
      // Find max salary for each department
      const maxSalaryByDept = {};
      employees.forEach(emp => {
        if (!maxSalaryByDept[emp.dept_id] || emp.salary > maxSalaryByDept[emp.dept_id]) {
          maxSalaryByDept[emp.dept_id] = emp.salary;
        }
      });
      
      // Filter employees who have the max salary in their department
      const result = employees.filter(emp => emp.salary === maxSalaryByDept[emp.dept_id]);
      return applyLimit(applyOrderBy(filterColumns(result)));
    }

    // AVG salary by department
    if (sqlLower.includes('avg(e.salary)') && sqlLower.includes('group by')) {
      const result = {};
      employees.forEach(emp => {
        const dept = departments.find(d => d.dept_id === emp.dept_id);
        if (!result[dept.dept_name]) {
          result[dept.dept_name] = { total: 0, count: 0 };
        }
        result[dept.dept_name].total += emp.salary;
        result[dept.dept_name].count += 1;
      });
      const avgResults = Object.keys(result).map(dept => ({
        dept_name: dept,
        avg_salary: Math.round(result[dept].total / result[dept].count)
      }));
      return applyLimit(applyOrderBy(avgResults));
    }

    // AVG salary overall
    if (sqlLower.includes('avg(salary)') && !sqlLower.includes('group by')) {
      const avg = employees.reduce((sum, e) => sum + e.salary, 0) / employees.length;
      return [{ average_salary: Math.round(avg) }];
    }

    // SUM salary by department (with GROUP BY)
    if (sqlLower.includes('sum(e.salary)') && sqlLower.includes('group by')) {
      const result = {};
      employees.forEach(emp => {
        const dept = departments.find(d => d.dept_id === emp.dept_id);
        if (!result[dept.dept_name]) {
          result[dept.dept_name] = 0;
        }
        result[dept.dept_name] += emp.salary;
      });
      const sumResults = Object.keys(result).map(dept => ({
        dept_name: dept,
        total_salary: result[dept]
      }));
      return applyLimit(applyOrderBy(sumResults));
    }

    // SUM salary overall
    if (sqlLower.includes('sum(salary)') && !sqlLower.includes('group by')) {
      const total = employees.reduce((sum, e) => sum + e.salary, 0);
      return [{ total_salary: total }];
    }

    // MAX salary with GROUP BY (highest salary in each department)
    if (sqlLower.includes('max(salary)') && sqlLower.includes('group by')) {
      console.log('🔍 MAX with GROUP BY detected');
      const result = {};
      
      if (sqlLower.includes('group by dept_id')) {
        // Group by dept_id
        employees.forEach(emp => {
          if (!result[emp.dept_id] || emp.salary > result[emp.dept_id]) {
            result[emp.dept_id] = emp.salary;
          }
        });
        const maxResults = Object.keys(result).map(deptId => ({
          dept_id: parseInt(deptId),
          highest_salary: result[deptId]
        }));
        console.log('✅ MAX by dept_id:', maxResults);
        return applyLimit(applyOrderBy(maxResults));
      } else if (sqlLower.includes('group by') && sqlLower.includes('dept_name')) {
        // Group by dept_name (with JOIN)
        employees.forEach(emp => {
          const dept = departments.find(d => d.dept_id === emp.dept_id);
          const deptName = dept ? dept.dept_name : 'Unknown';
          if (!result[deptName] || emp.salary > result[deptName]) {
            result[deptName] = emp.salary;
          }
        });
        const maxResults = Object.keys(result).map(dept => ({
          dept_name: dept,
          highest_salary: result[dept]
        }));
        console.log('✅ MAX by dept_name:', maxResults);
        return applyLimit(applyOrderBy(maxResults));
      }
    }

    // MAX salary with WHERE clause (second highest, third highest, etc.)
    if (sqlLower.includes('max(salary)') && sqlLower.includes('where salary <')) {
      // Extract the condition - e.g., "salary < (SELECT MAX(salary) FROM employees)"
      // This is for queries like second highest, third highest, etc.
      
      // For second highest: find max salary, then find max of remaining
      const maxSalary = Math.max(...employees.map(e => e.salary));
      const remainingSalaries = employees.map(e => e.salary).filter(s => s < maxSalary);
      
      if (remainingSalaries.length > 0) {
        const secondMax = Math.max(...remainingSalaries);
        // Return just the salary value as an aggregate result
        return [{ 'MAX(salary)': secondMax }];
      }
      return [];
    }

    // MAX salary (second highest) - fallback for queries with "second" keyword
    if (sqlLower.includes('second')) {
      const sorted = [...employees].sort((a, b) => b.salary - a.salary);
      return [sorted[1]];
    }

    // MAX salary - simple aggregate
    if (sqlLower.includes('max(salary)') && !sqlLower.includes('where')) {
      const max = Math.max(...employees.map(e => e.salary));
      return [{ 'MAX(salary)': max }];
    }

    // MIN salary with GROUP BY (lowest salary in each department)
    if (sqlLower.includes('min(salary)') && sqlLower.includes('group by')) {
      console.log('🔍 MIN with GROUP BY detected');
      const result = {};
      
      if (sqlLower.includes('group by dept_id')) {
        // Group by dept_id
        employees.forEach(emp => {
          if (!result[emp.dept_id] || emp.salary < result[emp.dept_id]) {
            result[emp.dept_id] = emp.salary;
          }
        });
        const minResults = Object.keys(result).map(deptId => ({
          dept_id: parseInt(deptId),
          lowest_salary: result[deptId]
        }));
        console.log('✅ MIN by dept_id:', minResults);
        return applyLimit(applyOrderBy(minResults));
      } else if (sqlLower.includes('group by') && sqlLower.includes('dept_name')) {
        // Group by dept_name (with JOIN)
        employees.forEach(emp => {
          const dept = departments.find(d => d.dept_id === emp.dept_id);
          const deptName = dept ? dept.dept_name : 'Unknown';
          if (!result[deptName] || emp.salary < result[deptName]) {
            result[deptName] = emp.salary;
          }
        });
        const minResults = Object.keys(result).map(dept => ({
          dept_name: dept,
          lowest_salary: result[dept]
        }));
        console.log('✅ MIN by dept_name:', minResults);
        return applyLimit(applyOrderBy(minResults));
      }
    }

    // MIN salary (overall minimum)
    if (sqlLower.includes('min(salary)')) {
      const min = Math.min(...employees.map(e => e.salary));
      return applyLimit(applyOrderBy(employees.filter(e => e.salary === min)));
    }

    // Department with highest avg salary
    if (sqlLower.includes('having avg')) {
      const result = {};
      employees.forEach(emp => {
        const dept = departments.find(d => d.dept_id === emp.dept_id);
        if (!result[dept.dept_name]) {
          result[dept.dept_name] = { total: 0, count: 0 };
        }
        result[dept.dept_name].total += emp.salary;
        result[dept.dept_name].count += 1;
      });
      let maxAvg = 0;
      let maxDept = '';
      Object.keys(result).forEach(dept => {
        const avg = result[dept].total / result[dept].count;
        if (avg > maxAvg) {
          maxAvg = avg;
          maxDept = dept;
        }
      });
      return applyLimit([{ dept_name: maxDept }]);
    }

    // Greater than average
    if (sqlLower.includes('salary >') && sqlLower.includes('avg')) {
      const avg = employees.reduce((sum, e) => sum + e.salary, 0) / employees.length;
      return applyLimit(applyOrderBy(employees.filter(e => e.salary > avg)));
    }

    // Salary equals specific value
    if (sqlLower.includes('salary =')) {
      const match = sql.match(/salary = (\d+)/i);
      if (match) {
        return applyLimit(applyOrderBy(employees.filter(e => e.salary === parseInt(match[1]))));
      }
    }

    // Salary between two values
    if (sqlLower.includes('between')) {
      const match = sql.match(/between (\d+) and (\d+)/i);
      if (match) {
        const min = parseInt(match[1]);
        const max = parseInt(match[2]);
        return applyLimit(applyOrderBy(employees.filter(e => e.salary >= min && e.salary <= max)));
      }
    }

    // Count by department with WHERE clause - MUST BE BEFORE general WHERE handler
    if ((sqlLower.includes('count(*)') || sqlLower.includes('count(emp_id)')) && sqlLower.includes('group by')) {
      console.log('🔍 COUNT with GROUP BY detected');
      
      // First, filter by WHERE clause if present
      let filteredEmployees = employees;
      
      if (sqlLower.includes('where')) {
        const whereMatch = sql.match(/where\s+(.*?)(?:\s+group by|\s+order by|\s+limit|$)/i);
        if (whereMatch) {
          const condition = whereMatch[1].trim();
          console.log('🔍 WHERE condition:', condition);
          filteredEmployees = employees.filter(emp => this.evaluateCondition(emp, condition));
          console.log('✅ Filtered employees:', filteredEmployees.length);
        }
      }
      
      // Then group by dept_id or dept_name
      const result = {};
      
      if (sqlLower.includes('group by dept_id')) {
        console.log('📊 Grouping by dept_id');
        // Group by dept_id
        filteredEmployees.forEach(emp => {
          result[emp.dept_id] = (result[emp.dept_id] || 0) + 1;
        });
        console.log('📊 Grouped result:', result);
        const finalResult = Object.keys(result).map(deptId => ({
          dept_id: parseInt(deptId),
          num_employees: result[deptId]
        }));
        console.log('✅ Final result:', finalResult);
        return applyLimit(applyOrderBy(finalResult));
      } else {
        console.log('📊 Grouping by dept_name');
        // Group by dept_name (with JOIN)
        filteredEmployees.forEach(emp => {
          const dept = departments.find(d => d.dept_id === emp.dept_id);
          const deptName = dept ? dept.dept_name : 'Unknown';
          result[deptName] = (result[deptName] || 0) + 1;
        });
        const finalResult = Object.keys(result).map(dept => ({
          dept_name: dept,
          employee_count: result[dept]
        }));
        return applyLimit(applyOrderBy(finalResult));
      }
    }

    // Handle WHERE with subquery (e.g., salary > (SELECT ...))
    if (sqlLower.includes('where') && sqlLower.includes('select') && !sqlLower.includes('group by')) {
      console.log('🔍 WHERE with subquery detected');
      
      // Extract the WHERE clause
      const whereMatch = sql.match(/where\s+(.+?)(?:\s+order by|\s+limit|$)/i);
      if (whereMatch) {
        const whereClause = whereMatch[1].trim();
        
        // Check for subquery patterns
        // Pattern: salary > (SELECT salary FROM employees WHERE emp_name = 'Name')
        const subqueryMatch = whereClause.match(/salary\s*([><=!]+)\s*\(SELECT\s+salary\s+FROM\s+employees\s+WHERE\s+emp_name\s*=\s*'([^']+)'\)/i);
        if (subqueryMatch) {
          const operator = subqueryMatch[1];
          const targetName = subqueryMatch[2];
          const targetEmp = employees.find(e => e.emp_name.toLowerCase() === targetName.toLowerCase());
          
          if (targetEmp) {
            console.log(`✅ Comparing with ${targetName}'s salary: ${targetEmp.salary}`);
            let filtered = [];
            
            if (operator === '>') {
              filtered = employees.filter(e => e.salary > targetEmp.salary);
            } else if (operator === '<') {
              filtered = employees.filter(e => e.salary < targetEmp.salary);
            } else if (operator === '=' || operator === '==') {
              filtered = employees.filter(e => e.salary === targetEmp.salary && e.emp_name !== targetName);
            }
            
            return applyLimit(applyOrderBy(filterColumns(filtered)));
          }
        }
        
        // Pattern: dept_id = (SELECT dept_id FROM employees WHERE emp_name = 'Name')
        const deptSubqueryMatch = whereClause.match(/dept_id\s*=\s*\(SELECT\s+dept_id\s+FROM\s+employees\s+WHERE\s+emp_name\s*=\s*'([^']+)'\)/i);
        if (deptSubqueryMatch) {
          const targetName = deptSubqueryMatch[1];
          const targetEmp = employees.find(e => e.emp_name.toLowerCase() === targetName.toLowerCase());
          
          if (targetEmp) {
            console.log(`✅ Finding employees in same dept as ${targetName} (dept_id: ${targetEmp.dept_id})`);
            // Exclude the target employee if specified
            const filtered = employees.filter(e => e.dept_id === targetEmp.dept_id && e.emp_name.toLowerCase() !== targetName.toLowerCase());
            return applyLimit(applyOrderBy(filterColumns(filtered)));
          }
        }
        
        // Pattern: salary > (SELECT AVG(salary) FROM employees JOIN departments WHERE dept_name = 'IT')
        const avgDeptSubqueryMatch = whereClause.match(/salary\s*>\s*\(SELECT\s+AVG\(salary\).*?dept_name\s*=\s*'([^']+)'\)/i);
        if (avgDeptSubqueryMatch) {
          const deptName = avgDeptSubqueryMatch[1];
          const deptEmps = employees.filter(e => {
            const dept = departments.find(d => d.dept_id === e.dept_id);
            return dept && dept.dept_name.toUpperCase() === deptName.toUpperCase();
          });
          
          if (deptEmps.length > 0) {
            const avgSalary = deptEmps.reduce((sum, e) => sum + e.salary, 0) / deptEmps.length;
            console.log(`✅ Average salary of ${deptName}: ${avgSalary}`);
            const filtered = employees.filter(e => e.salary > avgSalary);
            return applyLimit(applyOrderBy(filterColumns(filtered)));
          }
        }
      }
    }

    // Handle WHERE clause with AND/OR conditions (but skip if there's GROUP BY - handled separately)
    if (sqlLower.includes('where') && !sqlLower.includes('group by') && !sqlLower.includes('select')) {
      const whereMatch = sql.match(/where\s+(.+?)(?:\s+group by|\s+order by|\s+limit|$)/i);
      if (whereMatch) {
        const whereClause = whereMatch[1].trim();
        console.log('🔍 WHERE clause (no GROUP BY):', whereClause);
        
        let filtered = employees;
        
        // Check if it has AND/OR operators
        if (whereClause.toLowerCase().includes(' and ')) {
          // Split by AND and apply all conditions
          const conditions = whereClause.split(/\s+and\s+/i);
          console.log('🔀 AND conditions:', conditions);
          
          filtered = employees.filter(emp => {
            return conditions.every(condition => {
              return this.evaluateCondition(emp, condition.trim());
            });
          });
        } else if (whereClause.toLowerCase().includes(' or ')) {
          // Split by OR and apply any condition
          const conditions = whereClause.split(/\s+or\s+/i);
          console.log('🔀 OR conditions:', conditions);
          
          filtered = employees.filter(emp => {
            return conditions.some(condition => {
              return this.evaluateCondition(emp, condition.trim());
            });
          });
        } else {
          // Single condition
          filtered = employees.filter(emp => {
            return this.evaluateCondition(emp, whereClause);
          });
        }
        
        console.log(`✅ Filtered ${filtered.length} employees from ${employees.length} total (no GROUP BY)`);
        return applyLimit(applyOrderBy(filterColumns(filtered)));
      }
    }

    // Greater than specific value (fallback for simple queries)
    if (sqlLower.includes('salary >') && !sqlLower.includes('and') && !sqlLower.includes('or')) {
      const match = sql.match(/salary > (\d+)/i);
      if (match) {
        return applyLimit(applyOrderBy(employees.filter(e => e.salary > parseInt(match[1]))));
      }
    }

    // Less than specific value (fallback for simple queries)
    if (sqlLower.includes('salary <') && !sqlLower.includes('and') && !sqlLower.includes('or')) {
      const match = sql.match(/salary < (\d+)/i);
      if (match) {
        return applyLimit(applyOrderBy(employees.filter(e => e.salary < parseInt(match[1]))));
      }
    }

    // Count total (handles both COUNT(*) and COUNT(column_name))
    if (sqlLower.includes('count(') && !sqlLower.includes('group by')) {
      // Extract the alias if present (e.g., COUNT(*) as total or COUNT(emp_id))
      const countMatch = sql.match(/count\([^)]+\)(?:\s+as\s+(\w+))?/i);
      const alias = countMatch && countMatch[1] ? countMatch[1] : 'COUNT(emp_id)';
      return [{ [alias]: employees.length }];
    }

    // JOIN queries
    if (sqlLower.includes('join')) {
      // Start with all employees joined with departments
      let joinedData = employees.map(e => {
        const dept = departments.find(d => d.dept_id === e.dept_id);
        return { 
          emp_id: e.emp_id,
          emp_name: e.emp_name, 
          salary: e.salary,
          dept_id: e.dept_id,
          dept_name: dept ? dept.dept_name : null 
        };
      });
      
      // Apply WHERE clause if present
      if (sqlLower.includes('where')) {
        const whereMatch = sql.match(/where\s+(.*?)(?:\s+order by|\s+limit|$)/i);
        if (whereMatch) {
          const condition = whereMatch[1].trim();
          
          // Handle OR conditions
          if (condition.match(/\s+OR\s+/i)) {
            const orParts = condition.split(/\s+OR\s+/i);
            joinedData = joinedData.filter(row => {
              return orParts.some(part => this.evaluateJoinCondition(row, part.trim()));
            });
          }
          // Handle AND conditions
          else if (condition.match(/\s+AND\s+/i)) {
            const andParts = condition.split(/\s+AND\s+/i);
            joinedData = joinedData.filter(row => {
              return andParts.every(part => this.evaluateJoinCondition(row, part.trim()));
            });
          }
          // Single condition
          else {
            joinedData = joinedData.filter(row => this.evaluateJoinCondition(row, condition));
          }
        }
      }
      
      // Apply column selection
      let result = filterColumns(joinedData);
      
      // Apply DISTINCT if present
      if (sqlLower.includes('distinct')) {
        console.log('🔍 DISTINCT detected');
        const seen = new Set();
        result = result.filter(row => {
          const key = JSON.stringify(row);
          if (seen.has(key)) {
            return false;
          }
          seen.add(key);
          return true;
        });
        console.log(`✅ DISTINCT reduced to ${result.length} unique rows`);
      }
      
      // Apply ORDER BY and LIMIT
      return applyLimit(applyOrderBy(result));
    }

    // WHERE emp_name = 'Name'
    if (sqlLower.includes('emp_name') && sqlLower.includes('where')) {
      // Handle LIKE queries
      if (sqlLower.includes('like')) {
        const match = sql.match(/emp_name\s+LIKE\s+'([^']+)'/i);
        if (match) {
          const pattern = match[1];
          if (pattern.endsWith('%')) {
            // Starts with pattern
            const prefix = pattern.slice(0, -1).toLowerCase();
            return applyLimit(applyOrderBy(employees.filter(e => e.emp_name.toLowerCase().startsWith(prefix))));
          } else if (pattern.startsWith('%')) {
            // Ends with pattern
            const suffix = pattern.slice(1).toLowerCase();
            return applyLimit(applyOrderBy(employees.filter(e => e.emp_name.toLowerCase().endsWith(suffix))));
          } else if (pattern.startsWith('%') && pattern.endsWith('%')) {
            // Contains pattern
            const substring = pattern.slice(1, -1).toLowerCase();
            return applyLimit(applyOrderBy(employees.filter(e => e.emp_name.toLowerCase().includes(substring))));
          }
        }
      }
      
      // Handle exact match
      const match = sql.match(/emp_name\s*=\s*'([^']+)'/i);
      if (match) {
        return applyLimit(applyOrderBy(employees.filter(e => e.emp_name.toLowerCase() === match[1].toLowerCase())));
      }
    }

    // All employees
    if (sqlLower.includes('from employees') && !sqlLower.includes('where')) {
      return applyLimit(applyOrderBy(filterColumns(employees)));
    }

    // All departments
    if (sqlLower.includes('from departments')) {
      return applyLimit(applyOrderBy(filterColumns(departments)));
    }

    return [];
  }

  static evaluateJoinCondition(row, condition) {
    console.log('🔍 JOIN condition:', condition, 'Row:', row);
    
    // Remove table aliases (e.g., e.emp_name -> emp_name, d.dept_name -> dept_name)
    condition = condition.replace(/[a-z]\./gi, '');
    console.log('🔍 After removing alias:', condition);
    
    // Handle LIKE operator
    if (condition.match(/\s+LIKE\s+/i)) {
      const match = condition.match(/(\w+)\s+LIKE\s+'([^']+)'/i);
      if (match) {
        const col = match[1];
        const pattern = match[2];
        const value = String(row[col] || '').toLowerCase();
        
        if (pattern.endsWith('%') && !pattern.startsWith('%')) {
          // Starts with
          const prefix = pattern.slice(0, -1).toLowerCase();
          return value.startsWith(prefix);
        } else if (pattern.startsWith('%') && !pattern.endsWith('%')) {
          // Ends with
          const suffix = pattern.slice(1).toLowerCase();
          return value.endsWith(suffix);
        } else if (pattern.startsWith('%') && pattern.endsWith('%')) {
          // Contains
          const substring = pattern.slice(1, -1).toLowerCase();
          return value.includes(substring);
        }
      }
    }
    
    // Handle != operator (NOT equal)
    if (condition.includes('!=') || condition.includes('<>')) {
      const match = condition.match(/(\w+)\s*(?:!=|<>)\s*'([^']+)'/i);
      if (match) {
        const col = match[1];
        const value = match[2];
        const result = String(row[col] || '').toLowerCase() !== value.toLowerCase();
        console.log(`✓ ${col} != '${value}': ${result} (row value: ${row[col]})`);
        return result;
      }
    }
    
    // Handle equality operator
    if (condition.includes('=') && !condition.includes('!=') && !condition.includes('<=') && !condition.includes('>=')) {
      const match = condition.match(/(\w+)\s*=\s*'([^']+)'/i);
      if (match) {
        const col = match[1];
        const value = match[2];
        const result = String(row[col] || '').toLowerCase() === value.toLowerCase();
        console.log(`✓ ${col} = '${value}': ${result} (row value: ${row[col]})`);
        return result;
      }
    }
    
    // Handle other operators (>, <, >=, <=)
    const operators = ['>=', '<=', '>', '<'];
    for (const op of operators) {
      if (condition.includes(op)) {
        const parts = condition.split(op);
        if (parts.length === 2) {
          const col = parts[0].trim();
          const value = parts[1].trim().replace(/'/g, '');
          const rowValue = row[col];
          
          if (!isNaN(value) && !isNaN(rowValue)) {
            const numValue = parseFloat(value);
            const numRowValue = parseFloat(rowValue);
            
            switch(op) {
              case '>=': return numRowValue >= numValue;
              case '<=': return numRowValue <= numValue;
              case '>': return numRowValue > numValue;
              case '<': return numRowValue < numValue;
            }
          }
        }
      }
    }
    
    console.log('⚠️ Could not evaluate JOIN condition');
    return true;
  }
  
  static evaluateCondition(row, condition) {
    console.log('🔍 Evaluating condition:', condition, 'for row:', row);
    
    // Handle LIKE operator first (before other operators)
    if (condition.match(/\s+LIKE\s+/i)) {
      const match = condition.match(/(\w+)\s+LIKE\s+'([^']+)'/i);
      if (match) {
        const column = match[1].trim();
        const pattern = match[2];
        const rowValue = String(row[column] || '').toLowerCase();
        
        console.log(`  🔍 LIKE: column="${column}", pattern="${pattern}", rowValue="${rowValue}"`);
        
        if (pattern.endsWith('%') && !pattern.startsWith('%')) {
          // Starts with (e.g., 'A%')
          const prefix = pattern.slice(0, -1).toLowerCase();
          const result = rowValue.startsWith(prefix);
          console.log(`  ✓ Starts with "${prefix}": ${result}`);
          return result;
        } else if (pattern.startsWith('%') && !pattern.endsWith('%')) {
          // Ends with (e.g., '%a')
          const suffix = pattern.slice(1).toLowerCase();
          const result = rowValue.endsWith(suffix);
          console.log(`  ✓ Ends with "${suffix}": ${result}`);
          return result;
        } else if (pattern.startsWith('%') && pattern.endsWith('%')) {
          // Contains (e.g., '%test%')
          const substring = pattern.slice(1, -1).toLowerCase();
          const result = rowValue.includes(substring);
          console.log(`  ✓ Contains "${substring}": ${result}`);
          return result;
        } else {
          // Exact match (no wildcards)
          const result = rowValue === pattern.toLowerCase();
          console.log(`  ✓ Exact match "${pattern}": ${result}`);
          return result;
        }
      }
    }
    
    // Handle different operators
    const operators = [
      { op: '>=', test: (a, b) => a >= b },
      { op: '<=', test: (a, b) => a <= b },
      { op: '!=', test: (a, b) => a != b },
      { op: '<>', test: (a, b) => a != b },
      { op: '>', test: (a, b) => a > b },
      { op: '<', test: (a, b) => a < b },
      { op: '=', test: (a, b) => a == b }
    ];
    
    for (const { op, test } of operators) {
      if (condition.includes(op)) {
        const parts = condition.split(op);
        if (parts.length === 2) {
          const column = parts[0].trim();
          let value = parts[1].trim().replace(/'/g, '').replace(/"/g, '');
          
          const rowValue = row[column];
          
          // Try numeric comparison
          const numValue = parseFloat(value);
          const numRowValue = parseFloat(rowValue);
          
          if (!isNaN(numValue) && !isNaN(numRowValue)) {
            const result = test(numRowValue, numValue);
            console.log(`  ✓ ${column}: ${numRowValue} ${op} ${numValue} = ${result}`);
            return result;
          } else {
            // String comparison
            const result = test(String(rowValue).toLowerCase(), String(value).toLowerCase());
            console.log(`  ✓ ${column}: "${rowValue}" ${op} "${value}" = ${result}`);
            return result;
          }
        }
      }
    }
    
    console.log('  ⚠️ Could not evaluate condition');
    return true;
  }
}

export default QueryAI;
