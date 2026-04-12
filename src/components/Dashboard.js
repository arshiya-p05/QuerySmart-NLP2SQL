import { useState } from 'react';
import './Dashboard.css';
import Sidebar from './Sidebar';
import Navbar from './Navbar';
import HomePage from './pages/HomePage';
import UploadPage from './pages/UploadPage';
import TryNowPage from './pages/TryNowPage';
import TablesPage from './pages/TablesPage';
import SchemaPage from './pages/SchemaPage';
import HistoryPage from './pages/HistoryPage';
import AdminPanel from './pages/AdminPanel';
import UserManagement from './pages/UserManagement';

function Dashboard({ user, onLogout, theme, toggleTheme }) {
  const [activeView, setActiveView] = useState('home');

  const renderPage = () => {
    switch (activeView) {
      case 'home':
        return <HomePage user={user} />;
      case 'upload':
        return <UploadPage user={user} />;
      case 'query':
        return <TryNowPage user={user} />;
      case 'tables':
        return <TablesPage user={user} />;
      case 'schema':
        return <SchemaPage user={user} />;
      case 'history':
        return <HistoryPage user={user} />;
      case 'admin':
        return <AdminPanel user={user} />;
      case 'users':
        return <UserManagement user={user} />;
      default:
        return <HomePage user={user} />;
    }
  };

  return (
    <div className="dashboard">
      <Sidebar 
        activeView={activeView}
        setActiveView={setActiveView}
        user={user}
        onLogout={onLogout}
      />
      <div className="dashboard-main">
        <Navbar user={user} theme={theme} toggleTheme={toggleTheme} />
        <main className="dashboard-content">
          {renderPage()}
        </main>
      </div>
    </div>
  );
}

export default Dashboard;
