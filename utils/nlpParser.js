/**
 * NLP Parser - Converts natural language to SQL using Groq API
 */

const axios = require('axios');

/**
 * Convert natural language query to SQL
 */
async function convertToSQL(naturalLanguageQuery) {
  const apiKey = process.env.GROQ_API_KEY;
  
  if (!apiKey) {
    return {
      sql: null,
      explanation: null,
      error: 'GROQ_API_KEY not configured in .env file'
    };
  }
  
  // Simple schema for demo (you can expand this)
  const schemaDescription = `
Available Tables:
- employees: id, name, salary, dept_id, hire_date
- departments: id, name, location
  `;
  
  const prompt = `You are a SQL expert. Convert the following natural language query to SQL.

Database Schema:
${schemaDescription}

Rules:
- Generate ONLY SELECT queries (no INSERT, UPDATE, DELETE)
- Use proper SQL syntax
- Return valid, executable SQL

User Question: ${naturalLanguageQuery}

Return output in this format:
SQL:
<generated SQL query>

Explanation:
<brief explanation>`;

  try {
    const response = await axios.post(
      'https://api.groq.com/openai/v1/chat/completions',
      {
        model: 'llama-3.3-70b-versatile',
        messages: [
          {
            role: 'system',
            content: 'You are a SQL expert. Generate only valid SELECT SQL queries.'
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
    
    // Extract SQL and Explanation
    const sqlMatch = content.match(/SQL:\s*([\s\S]*?)(?=Explanation:|$)/i);
    const explMatch = content.match(/Explanation:\s*([\s\S]*?)$/i);
    
    let sql = sqlMatch ? sqlMatch[1].trim().replace(/```sql/g, '').replace(/```/g, '').trim().replace(/;$/, '') : '';
    sql = sql.replace(/\n/g, ' ').replace(/\s+/g, ' ').trim();
    const explanation = explMatch ? explMatch[1].trim() : '';

    return { sql, explanation, error: null };
    
  } catch (error) {
    console.error('NLP Parser Error:', error.response?.data || error.message);
    return {
      sql: null,
      explanation: null,
      error: error.message || 'Failed to generate SQL'
    };
  }
}

module.exports = {
  convertToSQL
};
