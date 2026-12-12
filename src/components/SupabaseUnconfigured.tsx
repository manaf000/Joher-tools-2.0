import { Package } from 'lucide-react';

export function SupabaseUnconfigured() {
  return (
    <div className="login-shell">
      <div className="glass-card login-card state-box">
        <div
          className="brand-mark"
          style={{ display: 'inline-flex', width: 48, height: 48, borderRadius: 16 }}
        >
          <Package size={24} />
        </div>
        <h1 className="page-title" style={{ fontSize: 22 }}>
          Supabase environment not configured
        </h1>
        <p className="text-muted" style={{ margin: 0, fontSize: 14 }}>
          Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to your environment configuration and
          reload the page.
        </p>
        <div className="code-box" style={{ width: '100%', textAlign: 'start' }}>
          VITE_SUPABASE_URL=https://your-project.supabase.co{'\n'}
          VITE_SUPABASE_ANON_KEY=your-anon-key
        </div>
      </div>
    </div>
  );
}
