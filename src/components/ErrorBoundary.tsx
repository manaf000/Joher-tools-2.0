import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'An unexpected rendering error occurred.',
    };
  }

  handleReload = () => {
    this.setState({ hasError: false, message: '' });
    window.location.hash = '#/';
  };

  render() {
    if (this.state.hasError) {
      const isAr =
        typeof document !== 'undefined' && document.documentElement.lang === 'ar';
      return (
        <div className="login-shell">
          <div className="glass-card login-card state-box">
            <div className="state-icon">
              <AlertTriangle size={24} />
            </div>
            <h1 className="page-title" style={{ fontSize: 22 }}>
              {isAr ? 'حدث خطأ ما' : 'Something went wrong'}
            </h1>
            <p className="caption" style={{ fontSize: 14 }}>
              {this.state.message}
            </p>
            <button type="button" className="btn btn-primary" onClick={this.handleReload}>
              <RotateCcw size={16} />
              {isAr ? 'العودة للرئيسية' : 'Return home'}
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
