import { useState, useEffect } from 'react';
import './Home.css';
import QueryAI from '../utils/QueryAI';
import Upload from './Upload';
import axios from 'axios';

function Home({ user, onLogout }) {
  const [activeView, setActiveView] = useState('query');
  const [query, setQuery] = useState('');
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [uploadedDataInfo, setUploadedDataInfo] = useState(null);
  const [queryHistory, setQueryHistory] = useState([]);
  const [uploadedSchema, setUploadedSchema] = useState(null);
  const [loading, setLoading] = useState(false);

  // Fetch query history and check for uploaded tables on mount
  useEffect(() => {
    fetchHistory();
    checkUploadedTables();
  }, []);

  const checkUploadedTables = async () => {
    try {
      const response = await axios.get('http://localhost:3001/api/tables');
      if (response.data.tables.length > 0) {
        setUploadedDataInfo({
          tableName: response.data.tables.join(', '),
          rowCount: 0,
          hasData: true
        });
        // Fetch schema for uploaded tables
        fetchUploadedSchema();
      }
    } catch (err) {
      console.error('Error checking tables:', err);
    }
  };

  const fetchUploadedSchema = async () => {
    try {
      const response = await axios.get('http://localhost:3001/api/schema');
      setUploadedSchema(response.data.schema);
    } catch (err) {
      console.error('Error fetching schema:', err);
    }
  };

  const fetchHistory = async () => {
    try {
      const token = localStorage.getItem('token');
      if (!token) return;

      const response = await axios.get('http://localhost:3001/api/history', {
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });
      setQueryHistory(response.data.history || []);
    } catch (err) {
      console.error('Error fetching history:', err);
    }
  };

  const handleQuerySubmit = async () => {
    setError('');
    setResult(null);
    setLoading(true);
    
    const token = localStorage.getItem('token');
    if (!token) {
      setError('Please login again');
      setLoading(false);
      return;
    }
    
    // Check if querying uploaded data
    if (uploadedDataInfo) {
      try {
        // Generate SQL for uploaded data
        const sqlResponse = await axios.post('http://localhost:3001/api/query-uploaded', 
          { question: query },
          {
            headers: {
              'Authorization': `Bearer ${token}`
            }
          }
        );
        
        if (sqlResponse.data.error) {
          setError(sqlResponse.data.error);
          setLoading(false);
          return;
        }
        
        const { sql, explanation, blocked, queryType, message, note } = sqlResponse.data;
        
        // Check if query was blocked
        if (blocked) {
          setResult({
            sql,
            explanation,
            blocked: true,
            queryType,
            message,
            note,
            data: [],
            columns: []
          });
          setLoading(false);
          return;
        }
        
        // Execute SQL on uploaded data
        const execResponse = await axios.post('http://localhost:3001/api/execute-uploaded', { sql });
        
        setResult({
          sql,
          explanation,
          data: execResponse.data.data,
          columns: execResponse.data.columns
        });
        
        // Refresh history
        fetchHistory();
      } catch (err) {
        setError(err.response?.data?.error || 'Failed to process query');
      } finally {
        setLoading(false);
      }
    } else {
      // Use default tables
      try {
        const response = await QueryAI.processQuery(query);
        
        if (response.error) {
          setError(response.error);
        } else {
          setResult(response);
          // Refresh history
          fetchHistory();
        }
      } catch (err) {
        setError('Failed to process query');
      } finally {
        setLoading(false);
      }
    }
  };

  const handleHomeClick = async () => {
    // Check if there are uploaded tables before clearing
    try {
      const response = await axios.get('http://localhost:3001/api/tables');
      if (response.data.tables.length > 0) {
        // Keep uploaded data info if tables exist
        setUploadedDataInfo({
          tableName: response.data.tables.join(', '),
          rowCount: 0,
          hasData: true
        });
      } else {
        setUploadedDataInfo(null);
      }
    } catch (err) {
      setUploadedDataInfo(null);
    }
    
    setActiveView('query');
    setQuery('');
    setResult(null);
    setError('');
  };

  const handleUploadSuccess = (uploadInfo) => {
    if (uploadInfo) {
      setUploadedDataInfo(uploadInfo);
      fetchUploadedSchema();
    } else {
      setUploadedDataInfo(null);
      setUploadedSchema(null);
    }
  };

  const renderQueryView = () => (
    <div className="query-section split-layout">
      <div className="query-panel">
        <h3>Ask a question about the database</h3>
        {uploadedDataInfo ? (
          <div className="data-info">
            <p>📊 Querying: <strong>{uploadedDataInfo.tableName}</strong></p>
            <button className="switch-btn" onClick={() => {
              setUploadedDataInfo(null);
              setResult(null);
              setError('');
            }}>
              Switch to Default Tables
            </button>
          </div>
        ) : (
          <div className="data-info default">
            <p>📊 Using default tables: <strong>employees</strong> and <strong>departments</strong></p>
          </div>
        )}
        <textarea
          className="query-input"
          placeholder="e.g., Show all employees with salary greater than 50000"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          rows={6}
          disabled={loading}
        />
        <button 
          className="submit-btn" 
          onClick={handleQuerySubmit}
          disabled={loading || !query.trim()}
        >
          {loading ? (
            <>
              <span className="spinner"></span>
              Processing...
            </>
          ) : (
            'Submit Query'
          )}
        </button>

        {error && <div className="error-message">{error}</div>}
      </div>

      <div className="results-panel">
        {loading ? (
          <div className="loading-placeholder">
            <div className="loading-spinner"></div>
            <p>Processing your query...</p>
          </div>
        ) : result ? (
          <div className="result-section">
            {result.blocked && (
              <div className="blocked-query-message">
                <h3>🚫 Query Blocked</h3>
                <p><strong>{result.message}</strong></p>
                <p>Query Type: <code>{result.queryType}</code></p>
                <div className="learning-note">
                  <p>📚 {result.note}</p>
                </div>
              </div>
            )}
            
            {result.sql && (
              <>
                <h4>Generated SQL:</h4>
                <div className="sql-output">{result.sql}</div>
              </>
            )}
            
            {result.data && result.data.length > 0 && (
              <>
                <h4>Results ({result.data.length} rows):</h4>
                <div className="table-container">
                  <table className="result-table">
                    <thead>
                      <tr>
                        {result.columns.map((col, idx) => (
                          <th key={idx}>{col}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {result.data.map((row, idx) => (
                        <tr key={idx}>
                          {result.columns.map((col, colIdx) => (
                            <td key={colIdx}>{row[col]}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
            
            {result.explanation && (
              <>
                <h4>Explanation:</h4>
                <div className="explanation-output">{result.explanation}</div>
              </>
            )}
          </div>
        ) : (
          <div className="no-results-placeholder">
            <p>💡 Submit a query to see results here</p>
          </div>
        )}
      </div>
    </div>
  );

  const renderTablesView = () => (
    <div className="tables-section">
      <h3>Database Tables</h3>
      <div className="schema-table">
        <h4>employees</h4>
        <table className="result-table">
          <thead>
            <tr>
              <th>emp_id</th>
              <th>emp_name</th>
              <th>salary</th>
              <th>dept_id</th>
            </tr>
          </thead>
          <tbody>
            <tr><td>101</td><td>Rahul</td><td>60000</td><td>1</td></tr>
            <tr><td>102</td><td>Anjali</td><td>55000</td><td>2</td></tr>
            <tr><td>103</td><td>Priya</td><td>70000</td><td>1</td></tr>
            <tr><td>104</td><td>Amit</td><td>45000</td><td>3</td></tr>
            <tr><td>105</td><td>Neha</td><td>80000</td><td>1</td></tr>
          </tbody>
        </table>
      </div>
      <div className="schema-table">
        <h4>departments</h4>
        <table className="result-table">
          <thead>
            <tr>
              <th>dept_id</th>
              <th>dept_name</th>
            </tr>
          </thead>
          <tbody>
            <tr><td>1</td><td>IT</td></tr>
            <tr><td>2</td><td>HR</td></tr>
            <tr><td>3</td><td>Finance</td></tr>
          </tbody>
        </table>
      </div>
    </div>
  );

  const renderSchemaView = () => {
    // Show uploaded schema if available
    if (uploadedSchema && Object.keys(uploadedSchema).length > 0) {
      return (
        <div className="schema-section">
          <h3>Uploaded Data Schema</h3>
          {Object.keys(uploadedSchema).map((tableName, idx) => (
            <div key={idx} className="schema-table">
              <h4>Table: {tableName}</h4>
              <table className="result-table">
                <thead>
                  <tr>
                    <th>Column Name</th>
                    <th>Data Type</th>
                  </tr>
                </thead>
                <tbody>
                  {uploadedSchema[tableName].columns.map((col, colIdx) => (
                    <tr key={colIdx}>
                      <td>{col}</td>
                      <td>{uploadedSchema[tableName].schema[col]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      );
    }

    // Show default schema
    return (
      <div className="schema-section">
        <h3>Database Schema</h3>
        <div className="schema-table">
          <h4>Table: employees</h4>
          <table className="result-table">
            <thead>
              <tr>
                <th>Column Name</th>
                <th>Data Type</th>
              </tr>
            </thead>
            <tbody>
              <tr><td>emp_id</td><td>int</td></tr>
              <tr><td>emp_name</td><td>varchar</td></tr>
              <tr><td>salary</td><td>int</td></tr>
              <tr><td>dept_id</td><td>int</td></tr>
            </tbody>
          </table>
        </div>
        <div className="schema-table">
          <h4>Table: departments</h4>
          <table className="result-table">
            <thead>
              <tr>
                <th>Column Name</th>
                <th>Data Type</th>
              </tr>
            </thead>
            <tbody>
              <tr><td>dept_id</td><td>int</td></tr>
              <tr><td>dept_name</td><td>varchar</td></tr>
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  const renderHistoryView = () => (
    <div className="history-section">
      <h3>Query History</h3>
      {queryHistory.length === 0 ? (
        <p className="no-history">No query history yet. Start asking questions!</p>
      ) : (
        <div className="history-list">
          {queryHistory.slice().reverse().map((item, idx) => (
            <div key={idx} className="history-item">
              <div className="history-header">
                <span className="history-type">{item.type === 'default' ? '📊 Default Tables' : '📁 Uploaded Data'}</span>
                <span className="history-time">{new Date(item.timestamp).toLocaleString()}</span>
              </div>
              <div className="history-question">
                <strong>Q:</strong> {item.question}
              </div>
              <div className="history-sql">
                <strong>SQL:</strong> <code>{item.sql}</code>
              </div>
              {item.explanation && (
                <div className="history-explanation">
                  <strong>Explanation:</strong> {item.explanation}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );

  return (
    <div className="home-container">
      <div className="navbar">
        <h2>DB Query Assistant</h2>
        <div className="menu-buttons">
          <button className="menu-btn" onClick={handleHomeClick}>
            Home
          </button>
          <button className="menu-btn" onClick={() => setActiveView('upload')}>
            Upload
          </button>
          <button className="menu-btn" onClick={() => setActiveView('tables')}>
            Tables
          </button>
          <button className="menu-btn" onClick={() => setActiveView('schema')}>
            Schema
          </button>
          <button className="menu-btn" onClick={() => setActiveView('history')}>
            History
          </button>
          <div className="profile-container">
            <button 
              className="profile-btn" 
              onClick={() => setShowProfileMenu(!showProfileMenu)}
            >
              {user ? (user.username ? user.username.charAt(0).toUpperCase() : 'U') : 'U'}
            </button>
            {user && user.role && (
              <span className={`role-badge role-${user.role}`}>
                {user.role === 'admin' ? '👑 Admin' : '👤 User'}
              </span>
            )}
            {showProfileMenu && (
              <div className="profile-dropdown">
                <div className="profile-info">
                  <p className="profile-username">{user?.username}</p>
                  <p className="profile-role">Role: {user?.role || 'user'}</p>
                </div>
                <button className="logout-btn" onClick={onLogout}>
                  Logout
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="content-area">
        {activeView === 'query' && renderQueryView()}
        {activeView === 'upload' && <Upload onUploadSuccess={handleUploadSuccess} />}
        {activeView === 'tables' && renderTablesView()}
        {activeView === 'schema' && renderSchemaView()}
        {activeView === 'history' && renderHistoryView()}
        {activeView === 'schema' && renderSchemaView()}
      </div>
    </div>
  );
}

export default Home;
