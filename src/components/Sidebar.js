import { useState } from 'react';
import './Sidebar.css';

function Sidebar({ activeView, setActiveView, user, onLogout }) {
  const [showProfileMenu, setShowProfileMenu] = useState(false);

  const menuItems = [
    { id: 'home', label: 'Home' },
    { id: 'tables', label: 'Tables' },
    { id: 'upload', label: 'Upload' },
    { id: 'query', label: 'Try Now' },
    { id: 'schema', label: 'Schema' },
    { id: 'history', label: 'History' }
  ];

  // Add Admin items for admin users
  const adminMenuItems = [
    { id: 'admin', label: 'Admin Panel' },
    { id: 'users', label: 'User Management' }
  ];
  
  const displayMenuItems = user?.role === 'admin' 
    ? [...menuItems, ...adminMenuItems] 
    : menuItems;

  return (
    <div className="sidebar-container">
      <div className="sidebar-header">
        <div className="sidebar-logo">
          <span className="logo-icon">⚡</span>
          <span className="logo-text">NLP-SQL</span>
        </div>
        {user && user.role && (
          <div className={`role-badge role-${user.role}`}>
            {user.role === 'admin' ? '👑' : '👤'} {user.role}
          </div>
        )}
      </div>

      <nav className="sidebar-nav">
        {displayMenuItems.map(item => (
          <button
            key={item.id}
            className={`nav-item ${activeView === item.id ? 'active' : ''} ${item.id === 'admin' ? 'admin-item' : ''}`}
            onClick={() => setActiveView(item.id)}
          >
            <span className="nav-icon">{item.icon}</span>
            <span className="nav-label">{item.label}</span>
          </button>
        ))}
      </nav>

      <div className="sidebar-footer">
        <div 
          className="user-profile" 
          onClick={() => setShowProfileMenu(!showProfileMenu)}
        >
          <div className="avatar">
            {user?.username?.charAt(0).toUpperCase() || 'U'}
          </div>
          <div className="user-info">
            <div className="user-name">{user?.username || 'User'}</div>
            <div className="user-role-text">{user?.role || 'user'}</div>
          </div>
        </div>

        {showProfileMenu && (
          <div className="profile-menu">
            <button className="profile-menu-item">
              <span>👤</span> Profile
            </button>
            <button className="profile-menu-item logout" onClick={onLogout}>
              <span>🚪</span> Logout
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export default Sidebar;
