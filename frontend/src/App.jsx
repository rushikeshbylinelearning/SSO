import React, { useState, useEffect, createContext, useContext } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { ThemeProvider } from '@mui/material/styles';
import { CssBaseline } from '@mui/material';
import { Toaster } from 'react-hot-toast';
import { AuthProvider, useAuth } from './context/AuthContext';
import { createAppTheme } from './theme/theme';
import ErrorBoundary from './components/ErrorBoundary';
import LoginPage from './pages/LoginPage';
import DashboardPage from './pages/DashboardPage';
import AdminDashboard from './pages/AdminDashboard';
import AddApplicationPage from './pages/AddApplicationPage';
import AddUserPage from './pages/AddUserPage';
import NotificationsPage from './pages/NotificationsPage';
import PrivateRoute from './components/PrivateRoute';

// Catch-all route component that redirects based on auth status
const CatchAllRoute = () => {
  const { user, loading } = useAuth();
  
  if (loading) {
    return null;
  }
  
  // If authenticated, redirect to dashboard; otherwise show login
  return user ? <Navigate to="/dashboard" replace /> : <LoginPage />;
};

// Theme context for dark mode
const ThemeContext = createContext();

export const useThemeMode = () => {
  return useContext(ThemeContext);
};

function App() {
  const [mode, setMode] = useState(() => {
    const savedMode = localStorage.getItem('themeMode');
    return savedMode || 'light';
  });

  const theme = React.useMemo(() => createAppTheme(mode), [mode]);

  const toggleThemeMode = () => {
    const newMode = mode === 'light' ? 'dark' : 'light';
    setMode(newMode);
    localStorage.setItem('themeMode', newMode);
  };

  return (
    <ErrorBoundary>
      <ThemeContext.Provider value={{ mode, toggleThemeMode }}>
        <ThemeProvider theme={theme}>
          <CssBaseline />
          <AuthProvider>
            <Toaster position="top-right" toastOptions={{ duration: 3000 }} />
            <Router>
              <Routes>
                <Route path="/login" element={<LoginPage />} />
                <Route
                  path="/dashboard"
                  element={
                    <PrivateRoute>
                      <DashboardPage />
                    </PrivateRoute>
                  }
                />
                <Route
                  path="/admin"
                  element={
                    <PrivateRoute adminOnly>
                      <AdminDashboard />
                    </PrivateRoute>
                  }
                />
                <Route
                  path="/admin/add-application"
                  element={
                    <PrivateRoute adminOnly>
                      <AddApplicationPage />
                    </PrivateRoute>
                  }
                />
                <Route
                  path="/admin/add-user"
                  element={
                    <PrivateRoute adminOnly>
                      <AddUserPage />
                    </PrivateRoute>
                  }
                />
                <Route
                  path="/notifications"
                  element={
                    <PrivateRoute>
                      <NotificationsPage />
                    </PrivateRoute>
                  }
                />
                {/* Root path - redirect to dashboard if authenticated, otherwise login */}
                <Route
                  path="/"
                  element={
                    <PrivateRoute>
                      <DashboardPage />
                    </PrivateRoute>
                  }
                />
                {/* Catch-all - redirect authenticated users to dashboard, others to login */}
                <Route path="*" element={<CatchAllRoute />} />
              </Routes>
            </Router>
          </AuthProvider>
        </ThemeProvider>
      </ThemeContext.Provider>
    </ErrorBoundary>
  );
}

export default App;