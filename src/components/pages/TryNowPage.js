import { useState } from 'react';
import QueryAI from '../../utils/QueryAI';
import CopyButton from '../CopyButton';
import VoiceInput from '../VoiceInput';
import './TryNowPage.css';

function TryNowPage({ user }) {
  const [query, setQuery] = useState('');
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleGenerateAndExecute = async () => {
    if (!query.trim()) {
      setError('Please enter a question');
      return;
    }

    setError('');
    setResult(null);
    setLoading(true);

    try {
      // Use QueryAI to process query (generates SQL and executes on default tables)
      const response = await QueryAI.processQuery(query);

      if (response.error) {
        setError(response.error);
        return;
      }

      setResult({
        sql: response.sql,
        explanation: response.explanation,
        data: response.data || [],
        columns: response.columns || [],
        message: response.message, // Include success message for INSERT/UPDATE/DELETE
        executed: true
      });
    } catch (err) {
      setError('Failed to process query');
    } finally {
      setLoading(false);
    }
  };

  const handleExplain = () => {
    if (!result || !result.explanation) {
      setError('Please generate a query first');
      return;
    }
    // Explanation is already shown, just scroll to it
    document.querySelector('.explanation-section')?.scrollIntoView({ behavior: 'smooth' });
  };

  const handleVoiceTranscript = (transcript) => {
    setQuery(transcript);
  };

  return (
    <div className="try-now-page">
      <div className="try-now-header">
        <h1>🧪 Try Now</h1>
        <p>Query the default database tables with natural language</p>
      </div>

      <div className="try-now-content">
        <div className="query-input-section card">
          <h2>Ask Your Question</h2>
          <p className="hint-text">
            Query the <strong>employees</strong> and <strong>departments</strong> tables
          </p>
          
          <div className="input-with-voice">
            <textarea
              className="large-prompt-input"
              placeholder="e.g., Show all employees with salary greater than 50000"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              rows={6}
              disabled={loading}
            />
            <div className="voice-input-wrapper">
              <VoiceInput 
                onTranscript={handleVoiceTranscript} 
                disabled={loading}
              />
            </div>
          </div>

          <div className="action-buttons">
            <button 
              className="btn-primary"
              onClick={handleGenerateAndExecute}
              disabled={loading || !query.trim()}
            >
              {loading ? (
                <>
                  <span className="spinner"></span>
                  Processing...
                </>
              ) : (
                'Generate & Execute'
              )}
            </button>

            <button 
              className="btn-secondary"
              onClick={handleExplain}
              disabled={!result}
            >
              Explain
            </button>
          </div>

          {error && <div className="error-message">{error}</div>}
        </div>

        {result && (
          <div className="results-container">
            {/* SQL Display */}
            <div className="result-card card">
              <div className="card-header">
                <h3>Generated SQL</h3>
                <CopyButton text={result.sql} />
              </div>
              <div className="sql-display">{result.sql}</div>
            </div>

            {/* Explanation */}
            {result.explanation && (
              <div className="result-card card explanation-section">
                <div className="card-header">
                  <h3>Explanation</h3>
                </div>
                <p className="explanation-text">{result.explanation}</p>
              </div>
            )}

            {/* Results Table or Success Message */}
            {result.message && (
              <div className="result-card card">
                <div className="card-header">
                  <h3>✅ Success</h3>
                </div>
                <p className="success-message">{result.message}</p>
              </div>
            )}

            {result.data && result.data.length > 0 && (
              <div className="result-card card">
                <div className="card-header">
                  <h3>Results ({result.data.length} rows)</h3>
                </div>
                <div className="table-container">
                  <table className="data-table">
                    <thead>
                      <tr>
                        {result.columns.map((col, idx) => (
                          <th key={idx}>{col}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {result.data.map((row, idx) => (
                        <tr key={idx}>
                          {result.columns.map((col, colIdx) => (
                            <td key={colIdx}>{row[col]}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {result.data && result.data.length === 0 && !result.message && (
              <div className="result-card card">
                <p className="no-results">No results found</p>
              </div>
            )}
          </div>
        )}

        {!result && !loading && (
          <div className="empty-state card">
            <div className="empty-icon">💡</div>
            <h3>Ready to Query?</h3>
            <p>Enter a question above and click "Generate Query" to get started</p>
            <div className="example-queries">
              <h4>Example Questions:</h4>
              <ul>
                <li>Show all employees with salary greater than 50000</li>
                <li>List all departments</li>
                <li>Find employees in the IT department</li>
                <li>Show average salary by department</li>
              </ul>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default TryNowPage;
