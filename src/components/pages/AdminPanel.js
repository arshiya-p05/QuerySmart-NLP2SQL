import { useState, useEffect } from 'react';
import axios from 'axios';
import './AdminPanel.css';

function AdminPanel({ user }) {
  const [tables, setTables] = useState([]);
  const [selectedTable, setSelectedTable] = useState(null);
  const [tableData, setTableData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [defaultTablesCache, setDefaultTablesCache] = useState({});

  // Modal states
  const [showAddModal, setShowAddModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [currentRow, setCurrentRow] = useState(null);
  const [formData, setFormData] = useState({});

  useEffect(() => {
    loadTables();
  }, []);

  const loadTables = async () => {
    try {
      const token = localStorage.getItem('token');

      // Load default tables
      const defaultRes = await axios.get('http://localhost:3001/api/default-tables', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      const defaultList = defaultRes.data.tables.map(t => ({
        tableName: t.name,
        rowCount: t.rowCount,
        type: 'default'
      }));

      // Cache default table data for instant viewing
      const cache = {};
      defaultRes.data.tables.forEach(t => {
        cache[t.name] = { tableName: t.name, columns: t.columns, rows: t.rows, rowCount: t.rowCount };
      });
      setDefaultTablesCache(cache);

      // Load uploaded tables
      let uploadedList = [];
      try {
        const uploadedRes = await axios.get('http://localhost:3001/api/tables', {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        uploadedList = uploadedRes.data.tables.map(t => ({
          tableName: t.tableName,
          rowCount: t.rowCount,
          type: 'uploaded'
        }));
      } catch (e) { /* no uploads yet */ }

      setTables([...defaultList, ...uploadedList]);
    } catch (err) {
      setError('Failed to load tables');
    }
  };

  const loadTableData = async (tableName, tableType) => {
    setLoading(true);
    setError('');
    setSelectedTable(tableName);

    // Default table — use cached data
    if (tableType === 'default' && defaultTablesCache[tableName]) {
      setTableData(defaultTablesCache[tableName]);
      setLoading(false);
      return;
    }

    // Uploaded table — fetch from server
    try {
      const token = localStorage.getItem('token');
      const response = await axios.get(`http://localhost:3001/api/table/${tableName}`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      setTableData(response.data);
    } catch (err) {
      setError('Failed to load table data');
    } finally {
      setLoading(false);
    }
  };

  const handleAddRow = () => {
    if (!tableData) return;
    const emptyRow = {};
    tableData.columns.forEach(col => {
      emptyRow[col] = '';
    });
    setFormData(emptyRow);
    setShowAddModal(true);
  };

  const handleEditRow = (row) => {
    setCurrentRow(row);
    setFormData({ ...row });
    setShowEditModal(true);
  };

  const handleDeleteRow = (row) => {
    setCurrentRow(row);
    setShowDeleteModal(true);
  };

  const executeSQL = async (sql) => {
    try {
      const token = localStorage.getItem('token');
      const response = await axios.post(
        'http://localhost:3001/api/execute-uploaded',
        { sql },
        { headers: { 'Authorization': `Bearer ${token}` } }
      );

      if (response.data.blocked) {
        setError(response.data.message);
        return false;
      }

      return true;
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to execute query');
      return false;
    }
  };

  const submitAddRow = async () => {
    const columns = Object.keys(formData).filter(key => formData[key] !== '');
    const values = columns.map(col => {
      const value = formData[col];
      // Check if it's a number
      if (!isNaN(value) && value !== '') {
        return value;
      }
      // Otherwise treat as string
      return `'${value.replace(/'/g, "''")}'`;
    });

    const sql = `INSERT INTO ${selectedTable} (${columns.map(c => `\`${c}\``).join(', ')}) VALUES (${values.join(', ')})`;
    
    const ok = await executeSQL(sql);
    if (ok) {
      setSuccess('Row added successfully!');
      setShowAddModal(false);
      const t = tables.find(t => t.tableName === selectedTable);
      loadTableData(selectedTable, t?.type);
      setTimeout(() => setSuccess(''), 3000);
    }
  };

  const submitEditRow = async () => {
    const updates = Object.keys(formData)
      .map(col => {
        const value = formData[col];
        if (!isNaN(value) && value !== '') return `\`${col}\` = ${value}`;
        return `\`${col}\` = '${String(value).replace(/'/g, "''")}'`;
      })
      .join(', ');

    const whereConditions = Object.keys(currentRow)
      .map(col => {
        const value = currentRow[col];
        if (!isNaN(value) && value !== '') return `\`${col}\` = ${value}`;
        return `\`${col}\` = '${String(value).replace(/'/g, "''")}'`;
      })
      .join(' AND ');

    const sql = `UPDATE ${selectedTable} SET ${updates} WHERE ${whereConditions}`;
    const ok = await executeSQL(sql);
    if (ok) {
      setSuccess('Row updated successfully!');
      setShowEditModal(false);
      const t = tables.find(t => t.tableName === selectedTable);
      loadTableData(selectedTable, t?.type);
      setTimeout(() => setSuccess(''), 3000);
    }
  };

  const submitDeleteRow = async () => {
    const whereConditions = Object.keys(currentRow)
      .map(col => {
        const value = currentRow[col];
        if (!isNaN(value) && value !== '') return `\`${col}\` = ${value}`;
        return `\`${col}\` = '${String(value).replace(/'/g, "''")}'`;
      })
      .join(' AND ');

    const sql = `DELETE FROM ${selectedTable} WHERE ${whereConditions}`;
    const ok = await executeSQL(sql);
    if (ok) {
      setSuccess('Row deleted successfully!');
      setShowDeleteModal(false);
      const t = tables.find(t => t.tableName === selectedTable);
      loadTableData(selectedTable, t?.type);
      setTimeout(() => setSuccess(''), 3000);
    }
  };

  const handleInputChange = (column, value) => {
    setFormData(prev => ({
      ...prev,
      [column]: value
    }));
  };

  if (user?.role !== 'admin') {
    return (
      <div className="admin-panel">
        <div className="access-denied">
          <div className="denied-icon">🚫</div>
          <h2>Access Denied</h2>
          <p>This page is only accessible to administrators.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="admin-panel">
      <div className="admin-header">
        <h1>👑 Admin Panel</h1>
        <p>Manage your database tables - Add, Edit, and Delete rows</p>
      </div>

      {error && (
        <div className="alert alert-error">
          {error}
          <button onClick={() => setError('')}>×</button>
        </div>
      )}

      {success && (
        <div className="alert alert-success">
          {success}
          <button onClick={() => setSuccess('')}>×</button>
        </div>
      )}

      <div className="admin-layout">
        {/* Sidebar - Table List */}
        <div className="tables-sidebar card">
          <div className="sidebar-title-row">
            <h2>📊 Tables</h2>
            <button className="refresh-btn" onClick={loadTables} title="Refresh">🔄</button>
          </div>
          {tables.length === 0 ? (
            <p className="no-tables">No tables found</p>
          ) : (
            <div className="table-list">
              {tables.map((table, idx) => (
                <button
                  key={idx}
                  className={`table-item ${selectedTable === table.tableName ? 'active' : ''}`}
                  onClick={() => loadTableData(table.tableName, table.type)}
                >
                  <span className="table-name">
                    {table.type === 'default' ? '🏠 ' : '📤 '}{table.tableName}
                  </span>
                  <span className="table-count">{table.rowCount} rows</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Main Content - Table Data */}
        <div className="table-content">
          {!selectedTable ? (
            <div className="empty-state card">
              <div className="empty-icon">📋</div>
              <h3>Select a Table</h3>
              <p>Choose a table from the sidebar to view and manage its data</p>
            </div>
          ) : loading ? (
            <div className="loading-state card">
              <div className="spinner"></div>
              <p>Loading table data...</p>
            </div>
          ) : tableData ? (
            <div className="table-view card">
              <div className="table-header">
                <div>
                  <h2>{selectedTable}</h2>
                  <p>{tableData.rowCount} rows • {tableData.columns.length} columns</p>
                </div>
                <button className="btn-primary" onClick={handleAddRow}>
                  + Add Row
                </button>
              </div>

              <div className="table-container">
                <table className="data-table">
                  <thead>
                    <tr>
                      {tableData.columns.map((col, idx) => (
                        <th key={idx}>{col}</th>
                      ))}
                      <th className="actions-column">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tableData.rows.map((row, idx) => (
                      <tr key={idx}>
                        {tableData.columns.map((col, colIdx) => (
                          <td key={colIdx}>{row[col]}</td>
                        ))}
                        <td className="actions-cell">
                          <button
                            className="btn-icon btn-edit"
                            onClick={() => handleEditRow(row)}
                            title="Edit"
                          >
                            ✏️
                          </button>
                          <button
                            className="btn-icon btn-delete"
                            onClick={() => handleDeleteRow(row)}
                            title="Delete"
                          >
                            🗑️
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}
        </div>
      </div>

      {/* Add Row Modal */}
      {showAddModal && (
        <div className="modal-overlay" onClick={() => setShowAddModal(false)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Add New Row</h3>
              <button className="modal-close" onClick={() => setShowAddModal(false)}>×</button>
            </div>
            <div className="modal-body">
              {tableData.columns.map((col, idx) => (
                <div key={idx} className="form-group">
                  <label>{col}</label>
                  <input
                    type="text"
                    value={formData[col] || ''}
                    onChange={(e) => handleInputChange(col, e.target.value)}
                    placeholder={`Enter ${col}`}
                  />
                </div>
              ))}
            </div>
            <div className="modal-footer">
              <button className="btn-secondary" onClick={() => setShowAddModal(false)}>
                Cancel
              </button>
              <button className="btn-primary" onClick={submitAddRow}>
                Add Row
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Row Modal */}
      {showEditModal && (
        <div className="modal-overlay" onClick={() => setShowEditModal(false)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Edit Row</h3>
              <button className="modal-close" onClick={() => setShowEditModal(false)}>×</button>
            </div>
            <div className="modal-body">
              {tableData.columns.map((col, idx) => (
                <div key={idx} className="form-group">
                  <label>{col}</label>
                  <input
                    type="text"
                    value={formData[col] || ''}
                    onChange={(e) => handleInputChange(col, e.target.value)}
                  />
                </div>
              ))}
            </div>
            <div className="modal-footer">
              <button className="btn-secondary" onClick={() => setShowEditModal(false)}>
                Cancel
              </button>
              <button className="btn-primary" onClick={submitEditRow}>
                Save Changes
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {showDeleteModal && (
        <div className="modal-overlay" onClick={() => setShowDeleteModal(false)}>
          <div className="modal-content modal-small" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Confirm Delete</h3>
              <button className="modal-close" onClick={() => setShowDeleteModal(false)}>×</button>
            </div>
            <div className="modal-body">
              <p>Are you sure you want to delete this row? This action cannot be undone.</p>
              <div className="row-preview">
                {currentRow && Object.entries(currentRow).slice(0, 3).map(([key, value], idx) => (
                  <div key={idx}>
                    <strong>{key}:</strong> {value}
                  </div>
                ))}
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn-secondary" onClick={() => setShowDeleteModal(false)}>
                Cancel
              </button>
              <button className="btn-danger" onClick={submitDeleteRow}>
                Delete Row
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default AdminPanel;
