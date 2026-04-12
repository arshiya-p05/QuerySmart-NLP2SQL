import { useState, useEffect } from 'react';
import axios from 'axios';
import './TablesPage.css';

function TablesPage({ user }) {
  const [tables, setTables] = useState([]);
  const [selectedTable, setSelectedTable] = useState(null);
  const [tableData, setTableData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [defaultTablesData, setDefaultTablesData] = useState({});

  useEffect(() => {
    loadTables();
  }, []);

  const loadTables = async () => {
    try {
      const token = localStorage.getItem('token');
      
      // Fetch default tables
      const defaultTablesResponse = await axios.get('http://localhost:3001/api/default-tables', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      
      const defaultTablesMap = {};
      defaultTablesResponse.data.tables.forEach(table => {
        defaultTablesMap[table.name] = {
          tableName: table.name,
          rowCount: table.rowCount,
          columns: table.columns,
          data: table.rows
        };
      });
      setDefaultTablesData(defaultTablesMap);

      const defaultList = defaultTablesResponse.data.tables.map(t => ({
        tableName: t.name,
        rowCount: t.rowCount,
        columns: t.columns.length,
        type: 'default'
      }));

      // Fetch uploaded tables (non-fatal if fails)
      let uploadedList = [];
      try {
        const uploadedTablesResponse = await axios.get('http://localhost:3001/api/tables', {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        uploadedList = uploadedTablesResponse.data.tables.map(t => ({
          tableName: t.tableName,
          rowCount: t.rowCount,
          columns: t.columns.length,
          type: 'uploaded'
        }));
      } catch (uploadErr) {
        console.warn('Could not load uploaded tables:', uploadErr.message);
      }

      setTables([...defaultList, ...uploadedList]);
    } catch (err) {
      console.error('Failed to load tables:', err);
      setTables([]);
    }
  };

  const handleViewTable = async (tableName) => {
    setLoading(true);
    setSelectedTable(tableName);
    
    // Check if it's a default table
    if (defaultTablesData[tableName]) {
      setTableData(defaultTablesData[tableName]);
      setLoading(false);
    } else {
      // For uploaded tables, fetch the data from backend
      try {
        const token = localStorage.getItem('token');
        const response = await axios.get(`http://localhost:3001/api/table/${tableName}`, {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        
        setTableData({
          tableName: response.data.tableName,
          columns: response.data.columns,
          data: response.data.rows
        });
        setLoading(false);
      } catch (err) {
        console.error('Failed to load table data:', err);
        setTableData({
          tableName,
          message: 'Failed to load table data. Please try again.'
        });
        setLoading(false);
      }
    }
  };

  return (
    <div className="tables-page">
      <div className="tables-header">
        <h1>📊 Database Tables</h1>
        <p>View all available tables in the database</p>
        <button className="btn-primary" onClick={loadTables} style={{ marginTop: '10px' }}>
          🔄 Refresh Tables
        </button>
      </div>

      {tables.length === 0 && (
        <div className="empty-state card" style={{ padding: '40px', textAlign: 'center', marginTop: '20px' }}>
          <div style={{ fontSize: '48px', marginBottom: '12px' }}>📭</div>
          <h3>No tables found</h3>
          <p style={{ color: 'var(--text-secondary)', marginBottom: '16px' }}>
            Your session may have expired. Try logging out and back in, or click Refresh.
          </p>
          <button className="btn-primary" onClick={loadTables}>🔄 Retry</button>
        </div>
      )}

      <div className="tables-grid">
        {tables.map((table, idx) => (
          <div 
            key={idx} 
            className={`table-card card ${selectedTable === table.tableName ? 'active' : ''}`}
            onClick={() => handleViewTable(table.tableName)}
          >
            <div className="table-card-header">
              <h3>{table.tableName}</h3>
              <span className={`table-type-badge ${table.type}`}>
                {table.type === 'default' ? '🏠' : '📤'}
              </span>
            </div>
            <div className="table-card-stats">
              <div className="stat">
                <span className="stat-label">Rows</span>
                <span className="stat-value">{table.rowCount}</span>
              </div>
              <div className="stat">
                <span className="stat-label">Columns</span>
                <span className="stat-value">{table.columns}</span>
              </div>
            </div>
            <button className="view-btn">View Data</button>
          </div>
        ))}
      </div>

      {tableData && (
        <div className="table-viewer card">
          <div className="viewer-header">
            <h2>📋 {tableData.tableName}</h2>
            <button className="close-btn" onClick={() => setTableData(null)}>✕</button>
          </div>
          
          {tableData.message ? (
            <div className="info-message">
              <p>{tableData.message}</p>
            </div>
          ) : (
            <div className="table-container">
              <table className="data-table">
                <thead>
                  <tr>
                    {tableData.columns.map((col, idx) => (
                      <th key={idx}>{col}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {tableData.data.map((row, idx) => (
                    <tr key={idx}>
                      {tableData.columns.map((col, colIdx) => (
                        <td key={colIdx}>{row[col]}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default TablesPage;
