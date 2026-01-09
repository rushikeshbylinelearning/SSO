const OAuthClient = require('../models/OAuthClient');
const { requireAdmin } = require('../middleware/auth');

/**
 * POST /api/oauth/clients
 * Create new OAuth 2.0 client
 * Admin only
 */
exports.createClient = async (req, res) => {
  try {
    const {
      name,
      clientType,
      redirectUris,
      grantTypes,
      pkceRequired,
      allowedScopes,
      supportsOIDC,
      responseTypes,
      app
    } = req.body;
    
    // Validate redirect URIs
    if (!redirectUris || !Array.isArray(redirectUris) || redirectUris.length === 0) {
      return res.status(400).json({
        error: 'redirect_uris_required',
        message: 'At least one redirect URI is required'
      });
    }
    
    // Validate redirect URI format
    for (const uri of redirectUris) {
      try {
        new URL(uri);
      } catch (error) {
        return res.status(400).json({
          error: 'invalid_redirect_uri',
          message: `Invalid redirect URI format: ${uri}`
        });
      }
    }
    
    // Create client
    const client = await OAuthClient.createClient({
      name,
      clientType: clientType || 'confidential',
      redirectUris,
      grantTypes: grantTypes || ['authorization_code'],
      pkceRequired: pkceRequired !== undefined ? pkceRequired : (clientType === 'public'),
      allowedScopes: allowedScopes || ['openid', 'profile', 'email'],
      supportsOIDC: supportsOIDC !== false,
      responseTypes: responseTypes || ['code'],
      app: app || null
    });
    
    res.status(201).json({
      success: true,
      client: {
        clientId: client.clientId,
        clientSecret: client.clientSecret, // Only returned on creation
        name: client.name,
        clientType: client.clientType,
        redirectUris: client.redirectUris,
        grantTypes: client.grantTypes,
        pkceRequired: client.pkceRequired,
        allowedScopes: client.allowedScopes,
        supportsOIDC: client.supportsOIDC,
        responseTypes: client.responseTypes
      },
      message: 'OAuth client created successfully. Save the client_secret - it will not be shown again.'
    });
    
  } catch (error) {
    console.error('Error creating OAuth client:', error);
    res.status(500).json({
      error: 'server_error',
      message: 'Failed to create OAuth client'
    });
  }
};

/**
 * GET /api/oauth/clients
 * List all OAuth clients
 * Admin only
 */
exports.listClients = async (req, res) => {
  try {
    const clients = await OAuthClient.find({})
      .populate('app', 'name appUrl')
      .select('-clientSecretHash')
      .sort({ createdAt: -1 });
    
    res.json({
      success: true,
      clients: clients.map(client => ({
        id: client._id,
        clientId: client.clientId,
        name: client.name,
        clientType: client.clientType,
        redirectUris: client.redirectUris,
        grantTypes: client.grantTypes,
        pkceRequired: client.pkceRequired,
        allowedScopes: client.allowedScopes,
        supportsOIDC: client.supportsOIDC,
        responseTypes: client.responseTypes,
        isActive: client.isActive,
        app: client.app,
        createdAt: client.createdAt,
        lastUsed: client.lastUsed
      }))
    });
    
  } catch (error) {
    console.error('Error listing OAuth clients:', error);
    res.status(500).json({
      error: 'server_error',
      message: 'Failed to list OAuth clients'
    });
  }
};

/**
 * GET /api/oauth/clients/:id
 * Get OAuth client details
 * Admin only
 */
exports.getClient = async (req, res) => {
  try {
    const client = await OAuthClient.findById(req.params.id)
      .populate('app', 'name appUrl')
      .select('-clientSecretHash');
    
    if (!client) {
      return res.status(404).json({
        error: 'client_not_found',
        message: 'OAuth client not found'
      });
    }
    
    res.json({
      success: true,
      client: {
        id: client._id,
        clientId: client.clientId,
        name: client.name,
        clientType: client.clientType,
        redirectUris: client.redirectUris,
        grantTypes: client.grantTypes,
        pkceRequired: client.pkceRequired,
        allowedScopes: client.allowedScopes,
        supportsOIDC: client.supportsOIDC,
        responseTypes: client.responseTypes,
        isActive: client.isActive,
        app: client.app,
        createdAt: client.createdAt,
        lastUsed: client.lastUsed
      }
    });
    
  } catch (error) {
    console.error('Error getting OAuth client:', error);
    res.status(500).json({
      error: 'server_error',
      message: 'Failed to get OAuth client'
    });
  }
};

/**
 * PUT /api/oauth/clients/:id
 * Update OAuth client
 * Admin only
 */
exports.updateClient = async (req, res) => {
  try {
    const client = await OAuthClient.findById(req.params.id);
    
    if (!client) {
      return res.status(404).json({
        error: 'client_not_found',
        message: 'OAuth client not found'
      });
    }
    
    // Update allowed fields
    if (req.body.name) client.name = req.body.name;
    if (req.body.redirectUris) {
      // Validate redirect URIs
      for (const uri of req.body.redirectUris) {
        try {
          new URL(uri);
        } catch (error) {
          return res.status(400).json({
            error: 'invalid_redirect_uri',
            message: `Invalid redirect URI format: ${uri}`
          });
        }
      }
      client.redirectUris = req.body.redirectUris;
    }
    if (req.body.allowedScopes) client.allowedScopes = req.body.allowedScopes;
    if (req.body.isActive !== undefined) client.isActive = req.body.isActive;
    
    await client.save();
    
    res.json({
      success: true,
      message: 'OAuth client updated successfully',
      client: {
        id: client._id,
        clientId: client.clientId,
        name: client.name,
        redirectUris: client.redirectUris,
        allowedScopes: client.allowedScopes,
        isActive: client.isActive
      }
    });
    
  } catch (error) {
    console.error('Error updating OAuth client:', error);
    res.status(500).json({
      error: 'server_error',
      message: 'Failed to update OAuth client'
    });
  }
};

/**
 * DELETE /api/oauth/clients/:id
 * Delete OAuth client
 * Admin only
 */
exports.deleteClient = async (req, res) => {
  try {
    const client = await OAuthClient.findById(req.params.id);
    
    if (!client) {
      return res.status(404).json({
        error: 'client_not_found',
        message: 'OAuth client not found'
      });
    }
    
    await client.deleteOne();
    
    res.json({
      success: true,
      message: 'OAuth client deleted successfully'
    });
    
  } catch (error) {
    console.error('Error deleting OAuth client:', error);
    res.status(500).json({
      error: 'server_error',
      message: 'Failed to delete OAuth client'
    });
  }
};




