import { useState, useEffect } from 'react';
import axios from 'axios';
import './SchemaPage.css';

function SchemaPage({ user }) {
  const [schema, setSchema] = useState({});
  const [loading, setLoading] = useState(true);

  // Default schema
  const defaultSchema = {
    employees: {
      columns: ['emp_id', 'emp_name', 'salary', 'dept_id'],
      schema: {
        emp_id: 'int',
        emp_name: 'varchar',
        salary: 'int',
        dept_id: 'int'
      }
    },
    departments: {
      columns: ['dept_id', 'dept_name'],
      schema: {
        dept_id: 'int',
        dept_name: 'varchar'
      }
    }
  };

  useEffect(() => {
    loadSchema();
  }, []);

  const loadSchema = async () => {
    try {
      const token = localStorage.getItem('token');
      const response = await axios.get('http://localhost:3001/api/schema', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      
      // Combine default schema with uploaded schema
      setSchema({
        ...defaultSchema,
        ...response.data.schema
      });
    } catch (err) {
      console.error('Failed to load schema:', err);
      setSchema(defaultSchema);
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="schema-page">
        <div className="loading-state">
          <div className="loading-spinner"></div>
          <p>Loading schema...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="schema-page">
      <div className="schema-header">
        <h1> Database Schema</h1>
        <p>View table structures and column definitions</p>
      </div>

      <div className="schema-grid">
        {Object.keys(schema).map((tableName, idx) => (
          <div key={idx} className="schema-card card">
            <div className="schema-card-header">
              <h2>📋 {tableName}</h2>
              <span className="column-count">
                {schema[tableName].columns.length} columns
              </span>
            </div>
            
            <div className="schema-table-container">
              <table className="schema-table">
                <thead>
                  <tr>
                    <th>Column Name</th>
                    <th>Data Type</th>
                  </tr>
                </thead>
                <tbody>
                  {schema[tableName].columns.map((col, colIdx) => (
                    <tr key={colIdx}>
                      <td className="column-name">{col}</td>
                      <td className="data-type">
                        <span className="type-badge">
                          {schema[tableName].schema[col]}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ))}
      </div>

      {Object.keys(schema).length === 0 && (
        <div className="empty-state card">
          <div className="empty-icon">📭</div>
          <h3>No Schema Available</h3>
          <p>Upload data to see schema information</p>
        </div>
      )}
    </div>
  );
}

export default SchemaPage;
