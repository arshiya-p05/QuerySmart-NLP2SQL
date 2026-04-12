import { useState, useEffect } from 'react';
import axios from 'axios';
import './HomePage.css';

function HomePage({ user }) {
  const [stats, setStats] = useState({
    totalTables: 0,
    totalQueries: 0,
    lastActivity: 'N/A'
  });

  useEffect(() => {
    fetchStats();
  }, []);

  const fetchStats = async () => {
    try {
      const token = localStorage.getItem('token');
      
      // Fetch tables count
      const tablesRes = await axios.get('http://localhost:3001/api/tables', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      
      // Fetch history
      const historyRes = await axios.get('http://localhost:3001/api/history', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      
      const history = historyRes.data.history || [];
      const lastQuery = history.length > 0 ? history[history.length - 1] : null;
      
      setStats({
        totalTables: tablesRes.data.tables.length + 2, // +2 for default tables
        totalQueries: history.length,
        lastActivity: lastQuery ? new Date(lastQuery.timestamp).toLocaleString() : 'N/A'
      });
    } catch (err) {
      console.error('Failed to fetch stats:', err);
    }
  };

  return (
    <div className="home-page">
      <div className="welcome-section">
        <h1 className="welcome-title">
          Welcome back, <span className="gradient-text">{user?.username}</span>! 👋
        </h1>
        <p className="welcome-subtitle">
          Ready to query your data with natural language?
        </p>
      </div>

      <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-icon role-icon">
            {user?.role === 'admin' ? '👑' : '👤'}
          </div>
          <div className="stat-content">
            <div className="stat-label">Your Role</div>
            <div className="stat-value">{user?.role || 'user'}</div>
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-icon">📊</div>
          <div className="stat-content">
            <div className="stat-label">Total Tables</div>
            <div className="stat-value">{stats.totalTables}</div>
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-icon">🔍</div>
          <div className="stat-content">
            <div className="stat-label">Total Queries</div>
            <div className="stat-value">{stats.totalQueries}</div>
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-icon">🕐</div>
          <div className="stat-content">
            <div className="stat-label">Last Activity</div>
            <div className="stat-value small">{stats.lastActivity}</div>
          </div>
        </div>
      </div>

      <div className="info-section">
        <div className="info-card">
          <h2>🎯 About This Project</h2>
          <div className="info-content">
            <div className="info-item">
              <span className="info-icon">💬</span>
              <div>
                <strong>Natural Language to SQL</strong>
                <p>Ask questions in plain English and get SQL queries instantly</p>
              </div>
            </div>
            <div className="info-item">
              <span className="info-icon">🔒</span>
              <div>
                <strong>Role-Based Access Control</strong>
                <p>Secure execution with admin and user permissions</p>
              </div>
            </div>
            <div className="info-item">
              <span className="info-icon">✅</span>
              <div>
                <strong>Safe Execution</strong>
                <p>Restricted queries are generated but not executed for learning</p>
              </div>
            </div>
            <div className="info-item">
              <span className="info-icon">📚</span>
              <div>
                <strong>Learning Mode</strong>
                <p>See SQL queries even when blocked to understand database operations</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default HomePage;
