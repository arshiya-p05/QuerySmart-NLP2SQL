import { useState, useEffect } from 'react';
import axios from 'axios';
import CopyButton from '../CopyButton';
import VoiceInput from '../VoiceInput';
import './UploadPage.css';

function UploadPage({ user }) {
  const [file, setFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [uploadResult, setUploadResult] = useState(null);
  const [error, setError] = useState('');
  const [allTables, setAllTables] = useState([]);
  
  // NLP Query state
  const [query, setQuery] = useState('');
  const [queryResult, setQueryResult] = useState(null);
  const [queryError, setQueryError] = useState('');
  const [querying, setQuerying] = useState(false);

  useEffect(() => {
    loadTables();
  }, []);

  const loadTables = async () => {
    try {
      const token = localStorage.getItem('token');
      const response = await axios.get('http://localhost:3001/api/tables', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      setAllTables(response.data.tables);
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
      setFile(null);
      loadTables();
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
        headers: { 'Authorization': `Bearer ${token}` }
      });
      
      setAllTables([]);
      setUploadResult(null);
      setQueryResult(null);
      setQueryError('');
      setQuery('');
    } catch (err) {
      setError('Failed to clear tables');
    }
  };

  const handleQuerySubmit = async () => {
    if (!query.trim()) {
      setQueryError('Please enter a question');
      return;
    }

    if (allTables.length === 0) {
      setQueryError('Please upload data first');
      return;
    }

    setQuerying(true);
    setQueryError('');
    setQueryResult(null);

    try {
      const token = localStorage.getItem('token');
      
      // Generate SQL using EXISTING endpoint
      const sqlResponse = await axios.post(
        'http://localhost:3001/api/query-uploaded',
        { question: query },
        { headers: { 'Authorization': `Bearer ${token}` } }
      );

      if (sqlResponse.data.error) {
        setQueryError(sqlResponse.data.error);
        return;
      }

      const { sql, explanation, blocked, queryType, message, note } = sqlResponse.data;

      // Check if query was blocked
      if (blocked) {
        setQueryResult({
          sql,
          explanation,
          blocked: true,
          queryType,
          message,
          note,
          data: [],
          columns: []
        });
        return;
      }

      // Execute SQL using EXISTING endpoint
      const execResponse = await axios.post('http://localhost:3001/api/execute-uploaded', { sql }, {
        headers: { 'Authorization': `Bearer ${token}` }
      });

      setQueryResult({
        sql,
        explanation,
        data: execResponse.data.data,
        columns: execResponse.data.columns
      });
    } catch (err) {
      setQueryError(err.response?.data?.error || 'Failed to process query');
    } finally {
      setQuerying(false);
    }
  };

  const handleVoiceTranscript = (transcript) => {
    setQuery(transcript);
  };

  return (
    <div className="upload-page">
      <div className="upload-header">
        <h1>📤 Upload Your Data</h1>
        <p>Upload CSV or Excel files and query them with natural language</p>
      </div>

      <div className="upload-layout">
        {/* SECTION 1: File Upload */}
        <div className="upload-section card">
          <h2>Upload File</h2>
          
          {allTables.length > 0 && (
            <div className="uploaded-tables-list">
              <h3>📊 Uploaded Tables ({allTables.length})</h3>
              <div className="tables-grid">
                {allTables.map((table, idx) => (
                  <div key={idx} className="table-chip">
                    {table.tableName}
                  </div>
                ))}
              </div>
              <button className="btn-secondary" onClick={handleClearAll}>
                Clear All Tables
              </button>
            </div>
          )}

          <div className="file-upload-area">
            <input
              type="file"
              accept=".csv,.xlsx,.xls"
              onChange={handleFileChange}
              className="file-input"
              id="file-upload"
            />
            <label htmlFor="file-upload" className="file-label">
              <span className="file-icon">📁</span>
              <span className="file-text">
                {file ? file.name : 'Choose CSV or Excel file'}
              </span>
            </label>
            
            <button
              className="btn-primary"
              onClick={handleUpload}
              disabled={!file || uploading}
            >
              {uploading ? (
                <>
                  <span className="spinner"></span>
                  Uploading...
                </>
              ) : (
                'Upload File'
              )}
            </button>
          </div>

          {error && <div className="error-message">{error}</div>}

          {uploadResult && (
            <div className="upload-success">
              <h3>✅ Upload Successful!</h3>
              <div className="upload-info">
                <p><strong>Table:</strong> {uploadResult.tableName}</p>
                <p><strong>Rows:</strong> {uploadResult.rowCount}</p>
                <p><strong>Columns:</strong> {uploadResult.columns.join(', ')}</p>
              </div>
              
              {uploadResult.relationships && uploadResult.relationships.length > 0 && (
                <div className="relationships">
                  <h4>🔗 Detected Relationships:</h4>
                  {uploadResult.relationships.map((rel, idx) => (
                    <p key={idx}>
                      <strong>{rel.table1}</strong> ↔ <strong>{rel.table2}</strong> on: {rel.commonColumns.join(', ')}
                    </p>
                  ))}
                </div>
              )}
              
              <h4>Data Preview:</h4>
              <div className="table-container">
                <table className="data-table">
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

        {/* SECTION 2: NLP Query Box (appears after upload) */}
        {allTables.length > 0 && (
          <div className="query-section card">
            <h2>💬 Ask Questions About Your Data</h2>
            <p className="query-hint">Use natural language to query your uploaded data</p>
            
            <div className="input-with-voice">
              <textarea
                className="query-textarea"
                placeholder="e.g., Show all records where progress is greater than 50%"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                rows={4}
                disabled={querying}
              />
              <div className="voice-input-wrapper">
                <VoiceInput 
                  onTranscript={handleVoiceTranscript} 
                  disabled={querying}
                />
              </div>
            </div>
            
            <button 
              className="btn-primary"
              onClick={handleQuerySubmit}
              disabled={querying || !query.trim()}
            >
              {querying ? (
                <>
                  <span className="spinner"></span>
                  Processing...
                </>
              ) : (
                'Generate & Execute'
              )}
            </button>

            {queryError && <div className="error-message">{queryError}</div>}

            {querying ? (
              <div className="loading-state">
                <div className="loading-spinner"></div>
                <p>Processing your query...</p>
              </div>
            ) : queryResult ? (
              <div className="query-results">
                {queryResult.blocked && (
                  <div className="blocked-message">
                    <h3>🚫 Query Blocked</h3>
                    <p><strong>{queryResult.message}</strong></p>
                    <p>Query Type: <code>{queryResult.queryType}</code></p>
                    <div className="learning-note">
                      <p>📚 {queryResult.note}</p>
                    </div>
                  </div>
                )}
                
                {queryResult.sql && (
                  <div className="sql-section">
                    <div className="section-header">
                      <h4>Generated SQL:</h4>
                      <CopyButton text={queryResult.sql} />
                    </div>
                    <div className="sql-display">{queryResult.sql}</div>
                  </div>
                )}
                
                {queryResult.data && queryResult.data.length > 0 && (
                  <div className="results-section">
                    <h4>Results ({queryResult.data.length} rows):</h4>
                    <div className="table-container">
                      <table className="data-table">
                        <thead>
                          <tr>
                            {queryResult.columns.map((col, idx) => (
                              <th key={idx}>{col}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {queryResult.data.map((row, idx) => (
                            <tr key={idx}>
                              {queryResult.columns.map((col, colIdx) => (
                                <td key={colIdx}>{row[col]}</td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
                
                {queryResult.data && queryResult.data.length === 0 && !queryResult.blocked && (
                  <p className="no-results">No results found</p>
                )}
                
                {queryResult.explanation && (
                  <div className="explanation-section">
                    <h4>Explanation:</h4>
                    <p>{queryResult.explanation}</p>
                  </div>
                )}
              </div>
            ) : (
              <div className="empty-state">
                <p>💡 Submit a query to see results here</p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default UploadPage;
