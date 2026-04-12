import { useState, useEffect } from 'react';
import './Upload.css';
import axios from 'axios';

function Upload({ onUploadSuccess }) {
  const [file, setFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [uploadResult, setUploadResult] = useState(null);
  const [error, setError] = useState('');
  const [allTables, setAllTables] = useState([]);
  
  // Chat interface state
  const [query, setQuery] = useState('');
  const [chatResult, setChatResult] = useState(null);
  const [chatError, setChatError] = useState('');
  const [querying, setQuerying] = useState(false);

  useEffect(() => {
    loadTables();
  }, []);

  const loadTables = async () => {
    try {
      const token = localStorage.getItem('token');
      
      const response = await axios.get('http://localhost:3001/api/tables', {
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });
      
      setAllTables(response.data.tables);
      
      // If tables exist, notify parent to maintain uploaded state
      if (response.data.tables.length > 0) {
        onUploadSuccess({ 
          tableName: response.data.tables.join(', '),
          rowCount: 0,
          hasData: true 
        });
      }
    } catch (err) {
      console.error('Failed to load tables:', err);
    }
  };

  const handleFileChange = (e) => {
    const selectedFile = e.target.files[0];
    if (selectedFile) {
      const ext = selectedFile.name.split('.').pop().toLowerCase();
      if (ext === 'csv' || ext === 'xlsx' || ext === 'xls') {
        setFile(selectedFile);
        setError('');
      } else {
        setError('Please upload a CSV or Excel file');
        setFile(null);
      }
    }
  };

  const handleUpload = async () => {
    if (!file) {
      setError('Please select a file');
      return;
    }

    setUploading(true);
    setError('');

    const formData = new FormData();
    formData.append('file', file);

    try {
      const token = localStorage.getItem('token');
      
      const response = await axios.post('http://localhost:3001/api/upload', formData, {
        headers: { 
          'Content-Type': 'multipart/form-data',
          'Authorization': `Bearer ${token}`
        }
      });

      setUploadResult(response.data);
      setAllTables(response.data.allTables.map(name => ({ tableName: name })));
      onUploadSuccess(response.data);
      setFile(null);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to upload file');
    } finally {
      setUploading(false);
    }
  };

  const handleClearAll = async () => {
    try {
      const token = localStorage.getItem('token');
      
      await axios.post('http://localhost:3001/api/clear-tables', {}, {
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });
      
      setAllTables([]);
      setUploadResult(null);
      setChatResult(null);
      setChatError('');
      setQuery('');
      // Notify parent that data is cleared
      onUploadSuccess(null);
    } catch (err) {
      setError('Failed to clear tables');
    }
  };

  const handleQuerySubmit = async () => {
    if (!query.trim()) {
      setChatError('Please enter a question');
      return;
    }

    if (allTables.length === 0) {
      setChatError('Please upload data first');
      return;
    }

    setQuerying(true);
    setChatError('');
    setChatResult(null);

    try {
      const token = localStorage.getItem('token');
      
      // Generate SQL
      const sqlResponse = await axios.post(
        'http://localhost:3001/api/query-uploaded',
        { question: query },
        {
          headers: {
            'Authorization': `Bearer ${token}`
          }
        }
      );

      if (sqlResponse.data.error) {
        setChatError(sqlResponse.data.error);
        return;
      }

      const { sql, explanation } = sqlResponse.data;

      // Execute SQL
      const execResponse = await axios.post('http://localhost:3001/api/execute-uploaded', { sql });

      setChatResult({
        sql,
        explanation,
        data: execResponse.data.data,
        columns: execResponse.data.columns
      });
    } catch (err) {
      setChatError(err.response?.data?.error || 'Failed to process query');
    } finally {
      setQuerying(false);
    }
  };

  return (
    <div className="upload-container">
      <div className="upload-left-panel">
        <h3>Upload Your Data</h3>
        <p>Upload CSV or Excel files. You can upload multiple tables and query across them!</p>

        {allTables.length > 0 && (
          <div className="uploaded-tables">
            <h4>📊 Uploaded Tables ({allTables.length})</h4>
            <div className="table-list">
              {allTables.map((table, idx) => (
                <div key={idx} className="table-item">
                  {table.tableName}
                </div>
              ))}
            </div>
            <button className="clear-btn" onClick={handleClearAll}>
              Clear All Tables
            </button>
          </div>
        )}

        <div className="upload-area">
          <input
            type="file"
            accept=".csv,.xlsx,.xls"
            onChange={handleFileChange}
            className="file-input"
            id="file-upload"
          />
          <label htmlFor="file-upload" className="file-label">
            {file ? file.name : 'Choose File'}
          </label>
          
          <button
            className="upload-btn"
            onClick={handleUpload}
            disabled={!file || uploading}
          >
            {uploading ? 'Uploading...' : 'Upload'}
          </button>
        </div>

        {error && <div className="error-message">{error}</div>}

        {uploadResult && (
          <div className="upload-success">
            <h4>✅ Upload Successful!</h4>
            <p><strong>Table:</strong> {uploadResult.tableName}</p>
            <p><strong>Rows:</strong> {uploadResult.rowCount}</p>
            <p><strong>Columns:</strong> {uploadResult.columns.join(', ')}</p>
            
            {uploadResult.relationships && uploadResult.relationships.length > 0 && (
              <>
                <h4>🔗 Detected Relationships:</h4>
                {uploadResult.relationships.map((rel, idx) => (
                  <p key={idx}>
                    <strong>{rel.table1}</strong> ↔ <strong>{rel.table2}</strong> on: {rel.commonColumns.join(', ')}
                  </p>
                ))}
              </>
            )}
            
            <h4>Data Preview:</h4>
            <div className="table-container">
              <table className="result-table">
                <thead>
                  <tr>
                    {uploadResult.columns.map((col, idx) => (
                      <th key={idx}>{col}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {uploadResult.preview.map((row, idx) => (
                    <tr key={idx}>
                      {uploadResult.columns.map((col, colIdx) => (
                        <td key={colIdx}>{row[col]}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Right Panel - Chat Interface */}
      <div className="upload-right-panel">
        {allTables.length > 0 ? (
          <div className="chat-section">
            <h3>💬 Ask Questions About Your Data</h3>
            <div className="query-area">
              <textarea
                className="query-input"
                placeholder="e.g., Show all records where progress is greater than 50%"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                rows={6}
                disabled={querying}
              />
              <button 
                className="submit-btn" 
                onClick={handleQuerySubmit}
                disabled={querying || !query.trim()}
              >
                {querying ? (
                  <>
                    <span className="spinner"></span>
                    Processing...
                  </>
                ) : (
                  'Submit Query'
                )}
              </button>
            </div>

            {chatError && <div className="error-message">{chatError}</div>}

            {querying ? (
              <div className="loading-placeholder">
                <div className="loading-spinner"></div>
                <p>Processing your query...</p>
              </div>
            ) : chatResult ? (
              <div className="result-section">
                {chatResult.sql && (
                  <>
                    <h4>Generated SQL:</h4>
                    <div className="sql-output">{chatResult.sql}</div>
                  </>
                )}
                
                {chatResult.data && chatResult.data.length > 0 && (
                  <>
                    <h4>Results ({chatResult.data.length} rows):</h4>
                    <div className="table-container">
                      <table className="result-table">
                        <thead>
                          <tr>
                            {chatResult.columns.map((col, idx) => (
                              <th key={idx}>{col}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {chatResult.data.map((row, idx) => (
                            <tr key={idx}>
                              {chatResult.columns.map((col, colIdx) => (
                                <td key={colIdx}>{row[col]}</td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
                
                {chatResult.data && chatResult.data.length === 0 && (
                  <p className="no-results">No results found</p>
                )}
                
                {chatResult.explanation && (
                  <>
                    <h4>Explanation:</h4>
                    <div className="explanation-output">{chatResult.explanation}</div>
                  </>
                )}
              </div>
            ) : (
              <div className="no-results-placeholder">
                <p>💡 Submit a query to see results here</p>
              </div>
            )}
          </div>
        ) : (
          <div className="no-data-placeholder">
            <p>📤 Upload data to start querying</p>
          </div>
        )}
      </div>
    </div>
  );
}

export default Upload;
