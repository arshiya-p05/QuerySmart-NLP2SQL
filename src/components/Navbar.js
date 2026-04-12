import './Navbar.css';

function Navbar({ user, theme, toggleTheme }) {
  return (
    <div className="navbar-container">
      <div className="navbar-left">
        <h1 className="page-title">Dashboard</h1>
      </div>
      
      <div className="navbar-right">
        <button className="theme-toggle" onClick={toggleTheme} title="Toggle theme">
          {theme === 'dark' ? '☀️' : '🌙'}
        </button>
        
        <div className="navbar-user">
          <span className="navbar-username">{user?.username}</span>
          <div className={`navbar-role-badge role-${user?.role}`}>
            {user?.role === 'admin' ? '👑' : '👤'}
          </div>
        </div>
      </div>
    </div>
  );
}

export default Navbar;
