import { Wrench } from 'lucide-react';
import { strings } from '../constants/strings.en';

export function SupabaseUnconfigured() {
  return (
    <div className="login-shell">
      <div className="glass-card login-card state-box">
        <div className="brand-mark" style={{ width: 48, height: 48, borderRadius: 16 }}>
          <Wrench size={24} />
        </div>
        <h1 className="page-title" style={{ fontSize: 22 }}>
          {strings.config.notConfiguredTitle}
        </h1>
        <p className="text-muted" style={{ margin: 0, fontSize: 14 }}>
          {strings.config.notConfiguredBody}
        </p>
        <div className="code-box" style={{ width: '100%', textAlign: 'start' }}>
          VITE_SUPABASE_URL=https://your-project.supabase.co{'\n'}
          VITE_SUPABASE_ANON_KEY=your-anon-key
        </div>
      </div>
    </div>
  );
}
