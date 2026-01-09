import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Box,
  Typography,
  Grid,
  TextField,
  MenuItem,
  Button,
  Paper,
  Checkbox,
  FormControlLabel,
  Divider,
} from '@mui/material';
import RedesignedLayout from '../components/layout/RedesignedLayout';
import api from '../utils/api';
import toast from 'react-hot-toast';

const AddApplicationPage = () => {
  const navigate = useNavigate();
  const [formData, setFormData] = useState({
    name: '',
    description: '',
    iconUrl: '',
    appUrl: '',
    ssoCallbackUrl: '',
    rolesAllowed: ['employee'],
    category: 'other',
    isActive: true
  });

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value
    }));
  };

  const handleRoleChange = (role) => {
    const currentRoles = formData.rolesAllowed;
    const newRoles = currentRoles.includes(role)
      ? currentRoles.filter(r => r !== role)
      : [...currentRoles, role];
    setFormData(prev => ({ ...prev, rolesAllowed: newRoles }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    
    const ensureProtocol = (url) => {
      if (!url || url.trim() === '') return undefined;
      const trimmedUrl = url.trim();
      if (trimmedUrl.startsWith('http://') || trimmedUrl.startsWith('https://')) {
        return trimmedUrl;
      }
      return `https://${trimmedUrl}`;
    };
    
    const cleanFormData = {
      ...formData,
      iconUrl: ensureProtocol(formData.iconUrl),
      appUrl: ensureProtocol(formData.appUrl),
      ssoCallbackUrl: ensureProtocol(formData.ssoCallbackUrl),
      description: formData.description.trim() || undefined,
    };
    
    try {
      await api.post('/apps', cleanFormData);
      toast.success('Application created successfully');
      navigate('/admin');
    } catch (error) {
      const errorMessage = error.response?.data?.message || 
                         error.response?.data?.errors?.map(e => e.msg).join(', ') ||
                         'Failed to create application';
      toast.error(errorMessage);
    }
  };

  return (
    <RedesignedLayout>
      <Box sx={{ mb: 4 }}>
        <Typography variant="h3" sx={{ fontWeight: 700, mb: 1 }}>
          Add Application
        </Typography>
        <Typography variant="body1" color="text.secondary" sx={{ fontSize: '1rem' }}>
          Create a new application for your SSO portal
        </Typography>
      </Box>

      <Paper 
        elevation={0}
        sx={{ 
          p: 4,
          bgcolor: 'background.paper',
          borderRadius: 3,
          border: '1px solid #e7e9f1',
        }}
      >
        <Box component="form" onSubmit={handleSubmit}>
          <Grid container spacing={3}>
            <Grid item xs={12}>
              <TextField
                fullWidth
                required
                label="App Name"
                name="name"
                value={formData.name}
                onChange={handleChange}
                placeholder="Enter app name"
              />
            </Grid>

            <Grid item xs={12}>
              <TextField
                fullWidth
                multiline
                rows={3}
                label="Description"
                name="description"
                value={formData.description}
                onChange={handleChange}
                placeholder="Enter app description"
              />
            </Grid>

            <Grid item xs={12}>
              <TextField
                fullWidth
                label="Icon URL"
                name="iconUrl"
                value={formData.iconUrl}
                onChange={handleChange}
                placeholder="example.com/icon.png or https://example.com/icon.png"
                helperText="Enter URL with or without https://"
              />
            </Grid>

            <Grid item xs={12}>
              <TextField
                fullWidth
                required
                label="App URL"
                name="appUrl"
                value={formData.appUrl}
                onChange={handleChange}
                placeholder="app.example.com or https://app.example.com"
                helperText="Enter URL with or without https://"
              />
            </Grid>

            <Grid item xs={12}>
              <TextField
                fullWidth
                label="SSO Callback URL"
                name="ssoCallbackUrl"
                value={formData.ssoCallbackUrl}
                onChange={handleChange}
                placeholder="https://app.example.com/auth/callback (optional)"
                helperText="Optional: If not provided, will auto-generate as {AppURL}/auth/callback"
              />
            </Grid>

            <Grid item xs={12}>
              <TextField
                fullWidth
                select
                label="Category"
                name="category"
                value={formData.category}
                onChange={handleChange}
              >
                <MenuItem value="productivity">Productivity</MenuItem>
                <MenuItem value="communication">Communication</MenuItem>
                <MenuItem value="development">Development</MenuItem>
                <MenuItem value="analytics">Analytics</MenuItem>
                <MenuItem value="other">Other</MenuItem>
              </TextField>
            </Grid>

            <Grid item xs={12}>
              <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600 }}>
                Roles Allowed
              </Typography>
              <Box sx={{ display: 'flex', gap: 2 }}>
                {['admin', 'employee'].map(role => (
                  <FormControlLabel
                    key={role}
                    control={
                      <Checkbox
                        checked={formData.rolesAllowed.includes(role)}
                        onChange={() => handleRoleChange(role)}
                        color="primary"
                      />
                    }
                    label={role.charAt(0).toUpperCase() + role.slice(1)}
                  />
                ))}
              </Box>
            </Grid>

            <Grid item xs={12}>
              <FormControlLabel
                control={
                  <Checkbox
                    name="isActive"
                    checked={formData.isActive}
                    onChange={handleChange}
                    color="primary"
                  />
                }
                label="Active"
              />
            </Grid>
          </Grid>

          <Divider sx={{ my: 3 }} />

          <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 2 }}>
            <Button 
              variant="outlined" 
              onClick={() => navigate('/admin')}
            >
              Cancel
            </Button>
            <Button type="submit" variant="contained">
              Create Application
            </Button>
          </Box>
        </Box>
      </Paper>
    </RedesignedLayout>
  );
};

export default AddApplicationPage;



