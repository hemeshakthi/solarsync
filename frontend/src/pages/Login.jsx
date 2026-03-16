import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Sun, Zap } from 'lucide-react';
import { useAuthStore } from '../store/authStore';
import toast from 'react-hot-toast';

export default function Login() {
  const [email,    setEmail]    = useState('');
  const [password, setPassword] = useState('');
  const [role,     setRole]     = useState('Solar Operator');
  const login    = useAuthStore((s) => s.login);
  const navigate = useNavigate();

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!email.trim()) { toast.error('Enter your email'); return; }
    if (!password)      { toast.error('Enter a password'); return; }
    login(email.trim(), role);
    toast.success(`Welcome, ${role}!`);
    navigate('/overview');
  };

  return (
    <div className="min-h-screen bg-gray-950 flex items-center justify-center p-4"
         style={{ background: 'radial-gradient(ellipse at 50% 0%, #1c1917 0%, #030712 70%)' }}>
      <div className="w-full max-w-md">
        {/* Logo */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-14 h-14 bg-yellow-400/10 border border-yellow-500/30 rounded-2xl mb-4">
            <Sun size={28} className="text-yellow-400" />
          </div>
          <h1 className="text-2xl font-bold text-white tracking-tight">SolarSync</h1>
          <p className="text-gray-500 text-sm mt-1">Tamil Nadu Solar Curtailment Management</p>
        </div>

        {/* Card */}
        <div className="bg-gray-900/80 border border-gray-700/50 rounded-2xl p-8 shadow-2xl backdrop-blur">
          <h2 className="text-white font-semibold text-lg mb-6">Sign in to your account</h2>

          <form onSubmit={handleSubmit} className="space-y-5">
            {/* Email */}
            <div>
              <label className="block text-gray-400 text-xs font-medium mb-1.5 uppercase tracking-wider">Email</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="operator@solarsync.in"
                className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2.5 text-white text-sm placeholder-gray-600 focus:outline-none focus:border-yellow-500/60 focus:ring-1 focus:ring-yellow-500/30 transition-all"
              />
            </div>

            {/* Password */}
            <div>
              <label className="block text-gray-400 text-xs font-medium mb-1.5 uppercase tracking-wider">Password</label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2.5 text-white text-sm placeholder-gray-600 focus:outline-none focus:border-yellow-500/60 focus:ring-1 focus:ring-yellow-500/30 transition-all"
              />
            </div>

            {/* Role */}
            <div>
              <label className="block text-gray-400 text-xs font-medium mb-2 uppercase tracking-wider">Role</label>
              <div className="grid grid-cols-2 gap-2">
                {['Solar Operator', 'Factory Manager'].map((r) => (
                  <label key={r} className={`flex items-center gap-2.5 p-3 rounded-lg border cursor-pointer transition-all ${
                    role === r
                      ? 'border-yellow-500/60 bg-yellow-400/10 text-yellow-300'
                      : 'border-gray-700 bg-gray-800/50 text-gray-400 hover:border-gray-600'
                  }`}>
                    <input
                      type="radio"
                      name="role"
                      value={r}
                      checked={role === r}
                      onChange={() => setRole(r)}
                      className="accent-yellow-400"
                    />
                    <div>
                      <div className="text-xs font-medium leading-tight">
                        {r}
                      </div>
                    </div>
                  </label>
                ))}
              </div>
            </div>

            <button
              type="submit"
              className="w-full flex items-center justify-center gap-2 bg-yellow-500 hover:bg-yellow-400 text-gray-950 font-semibold text-sm py-2.5 rounded-lg transition-all mt-2"
            >
              <Zap size={14} />
              Sign In
            </button>
          </form>

          <p className="text-gray-600 text-xs text-center mt-5">
            Demo mode — any credentials accepted
          </p>
        </div>
      </div>
    </div>
  );
}
