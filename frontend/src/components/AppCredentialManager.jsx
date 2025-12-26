import React, { useState, useEffect } from 'react';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  TextField,
  Grid,
  Box,
  Typography,
  Alert,
  CircularProgress,
  Chip,
  IconButton,
  Tooltip,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Paper,
  Switch,
  FormControlLabel,
} from '@mui/material';
import {
  Add as AddIcon,
  Edit as EditIcon,
  Delete as DeleteIcon,
  Visibility as VisibilityIcon,
  VisibilityOff as VisibilityOffIcon,
  Science as TestIcon,
} from '@mui/icons-material';
import api from '../utils/api';
import toast from 'react-hot-toast';

const AppCredentialManager = ({ userId, user, open, onClose }) => {
  const [credentials, setCredentials] = useState([]);
  const [apps, setApps] = useState([]);
  const [loading, setLoading] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editingCredential, setEditingCredential] = useState(null);
  const [formData, setFormData] = useState({
    appId: '',
    username: '',
    password: '',
    additionalData: {},
    isActive: true
  });
  const [showPassword, setShowPassword] = useState(false);
  const [testingAutoLogin, setTestingAutoLogin] = useState(null);

  useEffect(() => {
    if (open && userId) {
      fetchData();
    }
  }, [open, userId]);

  const fetchData = async () => {
    setLoading(true);
    try {
      const [credentialsRes, appsRes] = await Promise.all([
        api.get(`/users/${userId}/app-credentials`),
        api.get('/apps/all?limit=100')
      ]);
      
      setCredentials(credentialsRes.data.credentials);
      setApps(appsRes.data.apps);
    } catch (error) {
      console.error('Error fetching data:', error);
      toast.error('Failed to fetch data');
    } finally {
      setLoading(false);
    }
  };

  const handleFormSubmit = async (e) => {
    e.preventDefault();
    
    try {
      if (editingCredential) {
        await api.put(`/users/${userId}/app-credentials/${editingCredential._id}`, formData);
        toast.success('Credentials updated successfully');
      } else {
        await api.post(`/users/${userId}/app-credentials`, formData);
        toast.success('Credentials created successfully');
      }
      
      setShowForm(false);
      setEditingCredential(null);
      resetForm();
      fetchData();
    } catch (error) {
      console.error('Error saving credentials:', error);
      
      // Handle 409 Conflict - Credential already exists
      if (error.response?.status === 409) {
        const errorMessage = error.response?.data?.message || 'Credentials already exist for this user and application.';
        toast.error(errorMessage, {
          duration: 5000,
        });
        
        // Try to find and edit the existing credential
        const existingCredential = credentials.find(
          cred => cred.app._id === formData.appId
        );
        
        if (existingCredential) {
          // Auto-switch to edit mode for the existing credential
          setTimeout(() => {
            handleEdit(existingCredential);
            toast('Switched to edit mode for existing credentials', {
              icon: 'ℹ️',
              duration: 3000,
            });
          }, 1000);
        }
      } else {
        // Generic error for other cases
        const errorMessage = error.response?.data?.message || 'Failed to save credentials';
        toast.error(errorMessage);
      }
    }
  };

  const handleEdit = (credential) => {
    // Note: We can't decrypt the password, so we'll show empty password field
    setFormData({
      appId: credential.app._id,
      username: '', // We'll need to decrypt this
      password: '', // We'll need to decrypt this
      additionalData: credential.additionalData || {},
      isActive: credential.isActive
    });
    setEditingCredential(credential);
    setShowForm(true);
  };

  const handleDelete = async (credentialId) => {
    if (!window.confirm('Are you sure you want to delete these credentials?')) {
      return;
    }
    
    try {
      await api.delete(`/users/${userId}/app-credentials/${credentialId}`);
      toast.success('Credentials deleted successfully');
      fetchData();
    } catch (error) {
      console.error('Error deleting credentials:', error);
      toast.error('Failed to delete credentials');
    }
  };

  const handleTestAutoLogin = async (credential) => {
    setTestingAutoLogin(credential._id);
    try {
      const response = await api.post('/auth/test-auto-login', {
        appId: credential.app._id
      });
      
      toast.success('Auto-login test completed successfully');
      console.log('Auto-login test result:', response.data.testResult);
    } catch (error) {
      console.error('Auto-login test failed:', error);
      toast.error('Auto-login test failed');
    } finally {
      setTestingAutoLogin(null);
    }
  };

  const resetForm = () => {
    setFormData({
      appId: '',
      username: '',
      password: '',
      additionalData: {},
      isActive: true
    });
  };

  const handleNewCredential = () => {
    resetForm();
    setEditingCredential(null);
    setShowForm(true);
  };

  const handleCancel = () => {
    setShowForm(false);
    setEditingCredential(null);
    resetForm();
  };

  return (
    <>
      <Dialog open={open} onClose={onClose} maxWidth="lg" fullWidth>
        <DialogTitle>
          <Box sx={{ display: 'flex', justifyContent: 'between', alignItems: 'center' }}>
            <Typography variant="h6">
              Manage App Credentials for {user?.name}
            </Typography>
            <Button
              variant="contained"
              startIcon={<AddIcon />}
              onClick={handleNewCredential}
            >
              Add Credentials
            </Button>
          </Box>
        </DialogTitle>
        
        <DialogContent>
          {loading ? (
            <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
              <CircularProgress />
            </Box>
          ) : (
            <Box>
              <Alert severity="info" sx={{ mb: 3 }}>
                Manage application credentials for {user?.name}. These credentials will be used for automatic login to applications.
              </Alert>
              
              <TableContainer component={Paper}>
                <Table>
                  <TableHead>
                    <TableRow>
                      <TableCell>Application</TableCell>
                      <TableCell>Username</TableCell>
                      <TableCell>Status</TableCell>
                      <TableCell>Last Used</TableCell>
                      <TableCell align="right">Actions</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {credentials.map((credential) => (
                      <TableRow key={credential._id}>
                        <TableCell>
                          <Box sx={{ display: 'flex', alignItems: 'center' }}>
                            <Typography variant="subtitle2">
                              {credential.app.name}
                            </Typography>
                          </Box>
                        </TableCell>
                        <TableCell>
                          <Typography variant="body2" color="text.secondary">
                            {credential.username || 'Encrypted'}
                          </Typography>
                        </TableCell>
                        <TableCell>
                          <Chip
                            label={credential.isActive ? 'Active' : 'Inactive'}
                            color={credential.isActive ? 'success' : 'error'}
                            size="small"
                          />
                        </TableCell>
                        <TableCell>
                          <Typography variant="body2" color="text.secondary">
                            {credential.lastUsed 
                              ? new Date(credential.lastUsed).toLocaleDateString()
                              : 'Never'
                            }
                          </Typography>
                        </TableCell>
                        <TableCell align="right">
                          <Box sx={{ display: 'flex', gap: 1, justifyContent: 'flex-end' }}>
                            <Tooltip title="Test Auto-login">
                              <IconButton
                                size="small"
                                onClick={() => handleTestAutoLogin(credential)}
                                disabled={testingAutoLogin === credential._id}
                              >
                                {testingAutoLogin === credential._id ? (
                                  <CircularProgress size={16} />
                                ) : (
                                  <TestIcon fontSize="small" />
                                )}
                              </IconButton>
                            </Tooltip>
                            <Tooltip title="Edit">
                              <IconButton
                                size="small"
                                onClick={() => handleEdit(credential)}
                              >
                                <EditIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>
                            <Tooltip title="Delete">
                              <IconButton
                                size="small"
                                onClick={() => handleDelete(credential._id)}
                                color="error"
                              >
                                <DeleteIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>
                          </Box>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
              
              {credentials.length === 0 && (
                <Box sx={{ textAlign: 'center', py: 4 }}>
                  <Typography variant="h6" color="text.secondary" sx={{ mb: 2 }}>
                    No credentials found
                  </Typography>
                  <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
                    Add credentials to enable automatic login for this user.
                  </Typography>
                  <Button
                    variant="contained"
                    startIcon={<AddIcon />}
                    onClick={handleNewCredential}
                  >
                    Add First Credential
                  </Button>
                </Box>
              )}
            </Box>
          )}
        </DialogContent>
        
        <DialogActions>
          <Button onClick={onClose}>Close</Button>
        </DialogActions>
      </Dialog>

      {/* Credential Form Dialog */}
      <Dialog open={showForm} onClose={handleCancel} maxWidth="md" fullWidth>
        <DialogTitle>
          {editingCredential ? 'Edit App Credentials' : 'Add App Credentials'}
        </DialogTitle>
        
        <DialogContent>
          <Box component="form" onSubmit={handleFormSubmit} sx={{ mt: 2 }}>
            <Grid container spacing={3}>
              <Grid size={12}>
                <TextField
                  fullWidth
                  select
                  required
                  label="Application"
                  name="appId"
                  value={formData.appId}
                  onChange={(e) => setFormData(prev => ({ ...prev, appId: e.target.value }))}
                  SelectProps={{
                    native: true,
                  }}
                >
                  <option value="">Select an application</option>
                  {apps.map((app) => (
                    <option key={app._id} value={app._id}>
                      {app.name}
                    </option>
                  ))}
                </TextField>
              </Grid>
              
              <Grid size={12}>
                <TextField
                  fullWidth
                  required
                  label="Username"
                  name="username"
                  value={formData.username}
                  onChange={(e) => setFormData(prev => ({ ...prev, username: e.target.value }))}
                  placeholder="Enter username for the application"
                />
              </Grid>
              
              <Grid size={12}>
                <TextField
                  fullWidth
                  required
                  type={showPassword ? 'text' : 'password'}
                  label="Password"
                  name="password"
                  value={formData.password}
                  onChange={(e) => setFormData(prev => ({ ...prev, password: e.target.value }))}
                  placeholder="Enter password for the application"
                  InputProps={{
                    endAdornment: (
                      <IconButton
                        onClick={() => setShowPassword(!showPassword)}
                        edge="end"
                      >
                        {showPassword ? <VisibilityOffIcon /> : <VisibilityIcon />}
                      </IconButton>
                    ),
                  }}
                />
              </Grid>
              
              <Grid size={12}>
                <FormControlLabel
                  control={
                    <Switch
                      checked={formData.isActive}
                      onChange={(e) => setFormData(prev => ({ ...prev, isActive: e.target.checked }))}
                      color="primary"
                    />
                  }
                  label="Active"
                />
              </Grid>
            </Grid>
          </Box>
        </DialogContent>
        
        <DialogActions>
          <Button onClick={handleCancel}>Cancel</Button>
          <Button 
            onClick={handleFormSubmit} 
            variant="contained"
            disabled={!formData.appId || !formData.username || !formData.password}
          >
            {editingCredential ? 'Update' : 'Create'} Credentials
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
};

export default AppCredentialManager;
