import React, { useState, useEffect } from 'react';
import {
  Box,
  Typography,
  Card,
  CardContent,
  Grid,
  Avatar,
  CircularProgress,
} from '@mui/material';
import {
  Apps as AppsIcon,
  People as PeopleIcon,
  CheckCircle as CheckCircleIcon,
  AdminPanelSettings as AdminIcon,
} from '@mui/icons-material';
import RedesignedLayout from '../components/layout/RedesignedLayout';
import api from '../utils/api';
import toast from 'react-hot-toast';

const AdminDashboard = () => {
  const [loading, setLoading] = useState(false);
  const [stats, setStats] = useState(null);
  const [appsCount, setAppsCount] = useState(0);

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async () => {
    setLoading(true);
    try {
        const [usersRes, appsRes] = await Promise.all([
          api.get('/users/stats'),
        api.get('/apps/all?limit=1')
        ]);
        setStats(usersRes.data);
      setAppsCount(appsRes.data.pagination?.totalApps || 0);
    } catch (error) {
      console.error('Error fetching data:', error);
      toast.error('Failed to fetch data');
    } finally {
      setLoading(false);
    }
  };

  return (
    <RedesignedLayout>
      {/* Title Section */}
      <Box sx={{ mb: 4 }}>
        <Typography variant="h3" sx={{ fontWeight: 700, mb: 1 }}>
          Admin Dashboard
        </Typography>
        <Typography variant="body1" color="text.secondary" sx={{ fontSize: '1rem' }}>
          Overview of your SSO portal statistics
        </Typography>
      </Box>

      {/* Stats Cards */}
          {loading ? (
            <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', py: 8 }}>
              <CircularProgress size={60} />
            </Box>
          ) : (
        stats && (
          <Grid container spacing={3}>
                      <Grid item xs={12} sm={6} md={3}>
                        <Card 
                          elevation={0}
                          sx={{ 
                            height: '100%',
                            bgcolor: 'background.paper',
                            borderRadius: 3,
                            border: '1px solid #e7e9f1',
                          }}
                        >
                          <CardContent sx={{ textAlign: 'center', p: 3 }}>
                            <Avatar sx={{ bgcolor: 'primary.main', mx: 'auto', mb: 2, width: 56, height: 56 }}>
                              <PeopleIcon sx={{ fontSize: 28 }} />
                            </Avatar>
                            <Typography variant="h3" sx={{ fontWeight: 700, color: 'primary.main', mb: 1 }}>
                              {stats.overview.totalUsers}
                            </Typography>
                            <Typography variant="body1" color="text.secondary" sx={{ fontWeight: 500 }}>
                              Total Users
                            </Typography>
                          </CardContent>
                        </Card>
                      </Grid>
                      <Grid item xs={12} sm={6} md={3}>
                        <Card 
                          elevation={0}
                          sx={{ 
                            height: '100%',
                            bgcolor: 'background.paper',
                            borderRadius: 3,
                            border: '1px solid #e7e9f1',
                          }}
                        >
                          <CardContent sx={{ textAlign: 'center', p: 3 }}>
                            <Avatar sx={{ bgcolor: 'success.main', mx: 'auto', mb: 2, width: 56, height: 56 }}>
                              <CheckCircleIcon sx={{ fontSize: 28 }} />
                            </Avatar>
                            <Typography variant="h3" sx={{ fontWeight: 700, color: 'success.main', mb: 1 }}>
                              {stats.overview.activeUsers}
                            </Typography>
                            <Typography variant="body1" color="text.secondary" sx={{ fontWeight: 500 }}>
                              Active Users
                            </Typography>
                          </CardContent>
                        </Card>
                      </Grid>
                      <Grid item xs={12} sm={6} md={3}>
                        <Card 
                          elevation={0}
                          sx={{ 
                            height: '100%',
                            bgcolor: 'background.paper',
                            borderRadius: 3,
                            border: '1px solid #e7e9f1',
                          }}
                        >
                          <CardContent sx={{ textAlign: 'center', p: 3 }}>
                            <Avatar sx={{ bgcolor: 'secondary.main', mx: 'auto', mb: 2, width: 56, height: 56 }}>
                              <AdminIcon sx={{ fontSize: 28 }} />
                            </Avatar>
                            <Typography variant="h3" sx={{ fontWeight: 700, color: 'secondary.main', mb: 1 }}>
                              {stats.overview.adminUsers}
                            </Typography>
                            <Typography variant="body1" color="text.secondary" sx={{ fontWeight: 500 }}>
                              Administrators
                            </Typography>
                          </CardContent>
                        </Card>
                      </Grid>
                      <Grid item xs={12} sm={6} md={3}>
                        <Card 
                          elevation={0}
                          sx={{ 
                            height: '100%',
                            bgcolor: 'background.paper',
                            borderRadius: 3,
                            border: '1px solid #e7e9f1',
                          }}
                        >
                          <CardContent sx={{ textAlign: 'center', p: 3 }}>
                            <Avatar sx={{ bgcolor: 'warning.main', mx: 'auto', mb: 2, width: 56, height: 56 }}>
                              <AppsIcon sx={{ fontSize: 28 }} />
                            </Avatar>
                            <Typography variant="h3" sx={{ fontWeight: 700, color: 'warning.main', mb: 1 }}>
                              {appsCount}
                            </Typography>
                            <Typography variant="body1" color="text.secondary" sx={{ fontWeight: 500 }}>
                              Applications
                            </Typography>
                          </CardContent>
                        </Card>
                      </Grid>
                    </Grid>
          )
      )}
    </RedesignedLayout>
  );
};

export default AdminDashboard;