import { useState } from 'react';
import './LandingPage.css';
import AuthPage from './AuthPage';

function LandingPage({ onLogin }) {
  const [showAuth, setShowAuth] = useState(false);
  const [authMode, setAuthMode] = useState('login');

  if (showAuth) {
    return <AuthPage onLogin={onLogin} initialMode={authMode} />;
  }

  return (
    <div className="landing-page">
      {/* Navigation */}
      <nav className="landing-nav">
        <div className="nav-container">
          <div className="nav-logo">
            <span className="logo-icon">⚡</span>
            <span className="logo-text">NLP-SQL</span>
          </div>
          <div className="nav-links">
            <a href="#features">Features</a>
            <button 
              className="btn-secondary"
              onClick={() => {
                setAuthMode('login');
                setShowAuth(true);
              }}
            >
              Login
            </button>
            <button 
              className="btn-primary"
              onClick={() => {
                setAuthMode('signup');
                setShowAuth(true);
              }}
            >
              Get Started
            </button>
          </div>
        </div>
      </nav>

      {/* Hero Section */}
      <section className="hero-section">
        <div className="hero-container">
          <div className="hero-content">
            <h1 className="hero-title">
              Ask in English.<br />
              <span className="gradient-text">Execute with Control.</span>
            </h1>
            <p className="hero-subtitle">
              Convert natural language into optimized SQL queries with built-in 
              role-based protection and safe learning mode.
            </p>
            <div className="hero-buttons">
              <button 
                className="btn-primary btn-large"
                onClick={() => {
                  setAuthMode('signup');
                  setShowAuth(true);
                }}
              >
                Try Now →
              </button>
              <button className="btn-secondary btn-large">
                View Demo
              </button>
            </div>
          </div>
          <div className="hero-visual">
            <div className="visual-card">
              <div className="visual-step">
                <span className="step-icon">💬</span>
                <span className="step-text">Show all employees with salary &gt; 50000</span>
              </div>
              <div className="visual-arrow">↓</div>
              <div className="visual-step">
                <span className="step-icon">⚡</span>
                <span className="step-text">SELECT * FROM employees WHERE salary &gt; 50000</span>
              </div>
              <div className="visual-arrow">↓</div>
              <div className="visual-step">
                <span className="step-icon">✅</span>
                <span className="step-text">Results: 15 rows</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* How It Works */}
      <section className="how-it-works">
        <div className="section-container">
          <h2 className="section-title">How It Works</h2>
          <p className="section-subtitle">Three simple steps to query your database</p>
          
          <div className="steps-grid">
            <div className="step-card">
              <div className="step-number">1</div>
              <h3>Type Your Question</h3>
              <p>Ask in plain English - no SQL knowledge required</p>
            </div>
            <div className="step-card">
              <div className="step-number">2</div>
              <h3>AI Generates SQL</h3>
              <p>Our AI converts your question to optimized SQL</p>
            </div>
            <div className="step-card">
              <div className="step-number">3</div>
              <h3>Secure Execution</h3>
              <p>Role-based permissions ensure safe query execution</p>
            </div>
          </div>
        </div>
      </section>

      {/* Features */}
      <section id="features" className="features-section">
        <div className="section-container">
          <h2 className="section-title">Powerful Features</h2>
          <p className="section-subtitle">Everything you need for safe SQL querying</p>
          
          <div className="features-grid">
            <div className="feature-card card">
              <div className="feature-icon">🔐</div>
              <h3>Role-Based Security</h3>
              <p>Admin and User roles with granular permissions</p>
            </div>
            <div className="feature-card card">
              <div className="feature-icon">📤</div>
              <h3>Smart Upload Engine</h3>
              <p>Upload CSV/Excel files and query them instantly</p>
            </div>
            <div className="feature-card card">
              <div className="feature-icon">🎓</div>
              <h3>Learning Mode</h3>
              <p>See SQL for restricted queries without execution</p>
            </div>
            <div className="feature-card card">
              <div className="feature-icon">🗂️</div>
              <h3>Schema Visualization</h3>
              <p>Understand your database structure at a glance</p>
            </div>
            <div className="feature-card card">
              <div className="feature-icon">🕓</div>
              <h3>Query History</h3>
              <p>Track all queries with timestamps and status</p>
            </div>
            <div className="feature-card card">
              <div className="feature-icon">📋</div>
              <h3>Copy & Explain</h3>
              <p>Copy SQL queries and get detailed explanations</p>
            </div>
          </div>
        </div>
      </section>

      {/* Highlight Section */}
      <section className="highlight-section">
        <div className="section-container">
          <div className="highlight-card">
            <h2>Built for Safe Learning</h2>
            <p>
              Users can generate restricted queries (INSERT, UPDATE, DELETE) safely 
              without data loss. The system shows the SQL for learning purposes but 
              doesn't execute it - perfect for education and training.
            </p>
            <div className="highlight-example">
              <div className="example-query">
                <span className="query-label">User Query:</span>
                <span className="query-text">"Delete all employees"</span>
              </div>
              <div className="example-result">
                <span className="result-icon">🚫</span>
                <div>
                  <strong>Query Blocked</strong>
                  <p>SQL generated for learning: DELETE FROM employees</p>
                  <p className="result-note">This operation requires admin privileges.</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* CTA Section */}
      <section className="cta-section">
        <div className="section-container">
          <h2>Ready to Query Smarter?</h2>
          <p>Join developers using NLP-SQL for safer database interactions</p>
          <button 
            className="btn-primary btn-large"
            onClick={() => {
              setAuthMode('signup');
              setShowAuth(true);
            }}
          >
            Get Started Free →
          </button>
        </div>
      </section>

      {/* Footer */}
      <footer className="landing-footer">
        <div className="footer-container">
          <div className="footer-logo">
            <span className="logo-icon">⚡</span>
            <span className="logo-text">NLP-SQL</span>
          </div>
          <p>© 2026 QuerySmart: NLP-SQL. Built for safe database querying.</p>
        </div>
      </footer>
    </div>
  );
}

export default LandingPage;
