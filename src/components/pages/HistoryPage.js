import { useState, useEffect } from 'react';
import axios from 'axios';
import CopyButton from '../CopyButton';
import './HistoryPage.css';

function HistoryPage({ user }) {
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('all'); // all, default, uploaded

  useEffect(() => {
    loadHistory();
  }, []);

  const loadHistory = async () => {
    try {
      const token = localStorage.getItem('token');
      const response = await axios.get('http://localhost:3001/api/history', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      setHistory(response.data.history || []);
    } catch (err) {
      console.error('Failed to load history:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleClearHistory = async () => {
    if (!window.confirm('Are you sure you want to clear all history?')) {
      return;
    }

    try {
      const token = localStorage.getItem('token');
      await axios.delete('http://localhost:3001/api/history', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      setHistory([]);
    } catch (err) {
      console.error('Failed to clear history:', err);
    }
  };

  const filteredHistory = history.filter(item => {
    if (filter === 'all') return true;
    return item.type === filter;
  });

  if (loading) {
    return (
      <div className="history-page">
        <div className="loading-state">
          <div className="loading-spinner"></div>
          <p>Loading history...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="history-page">
      <div className="history-header">
        <div>
          <h1> Query History</h1>
          <p>View all your past queries and results</p>
        </div>
        {history.length > 0 && (
          <button className="btn-secondary" onClick={handleClearHistory}>
            Clear History
          </button>
        )}
      </div>

      <div className="filter-bar">
        <button 
          className={`filter-btn ${filter === 'all' ? 'active' : ''}`}
          onClick={() => setFilter('all')}
        >
          All ({history.length})
        </button>
        <button 
          className={`filter-btn ${filter === 'default' ? 'active' : ''}`}
          onClick={() => setFilter('default')}
        >
          Default Tables ({history.filter(h => h.type === 'default').length})
        </button>
        <button 
          className={`filter-btn ${filter === 'uploaded' ? 'active' : ''}`}
          onClick={() => setFilter('uploaded')}
        >
          Uploaded Data ({history.filter(h => h.type === 'uploaded').length})
        </button>
      </div>

      {filteredHistory.length === 0 ? (
        <div className="empty-state card">
          <div className="empty-icon">📭</div>
          <h3>No Query History</h3>
          <p>Start asking questions to build your query history</p>
        </div>
      ) : (
        <div className="history-list">
          {filteredHistory.slice().reverse().map((item, idx) => (
            <div key={idx} className="history-item card">
              <div className="history-item-header">
                <div className="history-meta">
                  <span className={`history-type-badge ${item.type}`}>
                    {item.type === 'default' ? ' Default' : ' Uploaded'}
                  </span>
                  {item.queryType && (
                    <span className={`query-type-badge ${item.queryType.toLowerCase()}`}>
                      {item.queryType}
                    </span>
                  )}
                  {item.allowed !== undefined && (
                    <span className={`status-badge ${item.allowed ? 'allowed' : 'blocked'}`}>
                      {item.allowed ? '✓ Executed' : ' Blocked'}
                    </span>
                  )}
                </div>
                <span className="history-time">
                  {new Date(item.timestamp).toLocaleString()}
                </span>
              </div>

              <div className="history-question">
                <strong>Question:</strong>
                <p>{item.question}</p>
              </div>

              <div className="history-sql">
                <div className="sql-header">
                  <strong>SQL Query:</strong>
                  <CopyButton text={item.sql} label="Copy SQL" />
                </div>
                <code className="sql-code">{item.sql}</code>
              </div>

              {item.explanation && (
                <div className="history-explanation">
                  <strong>Explanation:</strong>
                  <p>{item.explanation}</p>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default HistoryPage;
