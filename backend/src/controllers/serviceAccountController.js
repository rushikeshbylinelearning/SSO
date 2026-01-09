const ServiceAccount = require('../models/ServiceAccount');
const OAuthClient = require('../models/OAuthClient');
const User = require('../models/User');

/**
 * POST /api/service-accounts
 * Create new service account (Admin only)
 */
exports.createServiceAccount = async (req, res) => {
  try {
    const {
      name,
      description,
      scopes,
      allowedIPs,
      deniedIPs
    } = req.body;
    
    if (!name) {
      return res.status(400).json({
        success: false,
        error: 'MISSING_NAME',
        message: 'Service account name is required'
      });
    }
    
    // Validate scopes
    const validScopes = scopes || ['service:read', 'service:write'];
    if (!Array.isArray(validScopes) || validScopes.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'INVALID_SCOPES',
        message: 'At least one scope is required'
      });
    }
    
    // Create service account
    const serviceAccount = await ServiceAccount.createServiceAccount({
      name,
      description: description || '',
      scopes: validScopes,
      allowedIPs: allowedIPs || [],
      deniedIPs: deniedIPs || [],
      createdBy: req.user.id
    });
    
    res.status(201).json({
      success: true,
      serviceAccount: {
        accountId: serviceAccount.accountId,
        name: serviceAccount.name,
        description: serviceAccount.description,
        clientId: serviceAccount.clientId,
        clientSecret: serviceAccount.clientSecret, // Only shown once
        scopes: serviceAccount.scopes,
        allowedIPs: serviceAccount.allowedIPs,
        deniedIPs: serviceAccount.deniedIPs
      },
      message: 'Service account created successfully. Save the client_secret - it will not be shown again.'
    });
    
  } catch (error) {
    console.error('Error creating service account:', error);
    res.status(500).json({
      success: false,
      error: 'INTERNAL_ERROR',
      message: 'Failed to create service account'
    });
  }
};

/**
 * GET /api/service-accounts
 * List all service accounts (Admin only)
 */
exports.listServiceAccounts = async (req, res) => {
  try {
    const serviceAccounts = await ServiceAccount.find({})
      .populate('oauthClient', 'clientId name isActive')
      .populate('createdBy', 'name email')
      .sort({ createdAt: -1 });
    
    res.json({
      success: true,
      serviceAccounts: serviceAccounts.map(account => ({
        id: account._id,
        accountId: account.accountId,
        name: account.name,
        description: account.description,
        scopes: account.scopes,
        allowedIPs: account.allowedIPs,
        deniedIPs: account.deniedIPs,
        isActive: account.isActive,
        lastUsed: account.lastUsed,
        lastUsedIP: account.lastUsedIP,
        usageCount: account.usageCount,
        createdAt: account.createdAt,
        createdBy: account.createdBy
      }))
    });
    
  } catch (error) {
    console.error('Error listing service accounts:', error);
    res.status(500).json({
      success: false,
      error: 'INTERNAL_ERROR',
      message: 'Failed to list service accounts'
    });
  }
};

/**
 * GET /api/service-accounts/:id
 * Get service account details (Admin only)
 */
exports.getServiceAccount = async (req, res) => {
  try {
    const serviceAccount = await ServiceAccount.findById(req.params.id)
      .populate('oauthClient', 'clientId name isActive')
      .populate('createdBy', 'name email');
    
    if (!serviceAccount) {
      return res.status(404).json({
        success: false,
        error: 'SERVICE_ACCOUNT_NOT_FOUND',
        message: 'Service account not found'
      });
    }
    
    res.json({
      success: true,
      serviceAccount: {
        id: serviceAccount._id,
        accountId: serviceAccount.accountId,
        name: serviceAccount.name,
        description: serviceAccount.description,
        scopes: serviceAccount.scopes,
        allowedIPs: serviceAccount.allowedIPs,
        deniedIPs: serviceAccount.deniedIPs,
        isActive: serviceAccount.isActive,
        lastUsed: serviceAccount.lastUsed,
        lastUsedIP: serviceAccount.lastUsedIP,
        usageCount: serviceAccount.usageCount,
        createdAt: serviceAccount.createdAt,
        createdBy: serviceAccount.createdBy,
        oauthClient: serviceAccount.oauthClient
      }
    });
    
  } catch (error) {
    console.error('Error getting service account:', error);
    res.status(500).json({
      success: false,
      error: 'INTERNAL_ERROR',
      message: 'Failed to get service account'
    });
  }
};

/**
 * PUT /api/service-accounts/:id
 * Update service account (Admin only)
 */
exports.updateServiceAccount = async (req, res) => {
  try {
    const serviceAccount = await ServiceAccount.findById(req.params.id);
    
    if (!serviceAccount) {
      return res.status(404).json({
        success: false,
        error: 'SERVICE_ACCOUNT_NOT_FOUND',
        message: 'Service account not found'
      });
    }
    
    // Update allowed fields
    if (req.body.name) serviceAccount.name = req.body.name;
    if (req.body.description !== undefined) serviceAccount.description = req.body.description;
    if (req.body.scopes) {
      if (!Array.isArray(req.body.scopes) || req.body.scopes.length === 0) {
        return res.status(400).json({
          success: false,
          error: 'INVALID_SCOPES',
          message: 'Scopes must be a non-empty array'
        });
      }
      serviceAccount.scopes = req.body.scopes;
    }
    if (req.body.allowedIPs) serviceAccount.allowedIPs = req.body.allowedIPs;
    if (req.body.deniedIPs) serviceAccount.deniedIPs = req.body.deniedIPs;
    if (req.body.isActive !== undefined) serviceAccount.isActive = req.body.isActive;
    
    await serviceAccount.save();
    
    res.json({
      success: true,
      message: 'Service account updated successfully',
      serviceAccount: {
        id: serviceAccount._id,
        accountId: serviceAccount.accountId,
        name: serviceAccount.name,
        description: serviceAccount.description,
        scopes: serviceAccount.scopes,
        allowedIPs: serviceAccount.allowedIPs,
        deniedIPs: serviceAccount.deniedIPs,
        isActive: serviceAccount.isActive
      }
    });
    
  } catch (error) {
    console.error('Error updating service account:', error);
    res.status(500).json({
      success: false,
      error: 'INTERNAL_ERROR',
      message: 'Failed to update service account'
    });
  }
};

/**
 * DELETE /api/service-accounts/:id
 * Delete service account (Admin only)
 */
exports.deleteServiceAccount = async (req, res) => {
  try {
    const serviceAccount = await ServiceAccount.findById(req.params.id);
    
    if (!serviceAccount) {
      return res.status(404).json({
        success: false,
        error: 'SERVICE_ACCOUNT_NOT_FOUND',
        message: 'Service account not found'
      });
    }
    
    // Delete associated OAuth client
    try {
      await OAuthClient.findByIdAndDelete(serviceAccount.oauthClient);
    } catch (clientError) {
      console.warn('Error deleting OAuth client:', clientError);
      // Continue even if client deletion fails
    }
    
    // Delete service account
    await serviceAccount.deleteOne();
    
    res.json({
      success: true,
      message: 'Service account deleted successfully'
    });
    
  } catch (error) {
    console.error('Error deleting service account:', error);
    res.status(500).json({
      success: false,
      error: 'INTERNAL_ERROR',
      message: 'Failed to delete service account'
    });
  }
};

/**
 * POST /api/service-accounts/:id/rotate-secret
 * Rotate service account client secret (Admin only)
 */
exports.rotateSecret = async (req, res) => {
  try {
    const serviceAccount = await ServiceAccount.findById(req.params.id)
      .populate('oauthClient');
    
    if (!serviceAccount) {
      return res.status(404).json({
        success: false,
        error: 'SERVICE_ACCOUNT_NOT_FOUND',
        message: 'Service account not found'
      });
    }
    
    // Generate new client secret
    const newSecret = OAuthClient.generateClientSecret();
    
    // Update OAuth client secret
    serviceAccount.oauthClient.clientSecret = newSecret;
    await serviceAccount.oauthClient.save();
    
    res.json({
      success: true,
      message: 'Client secret rotated successfully',
      clientSecret: newSecret, // Only shown once
      warning: 'Save this secret - it will not be shown again'
    });
    
  } catch (error) {
    console.error('Error rotating service account secret:', error);
    res.status(500).json({
      success: false,
      error: 'INTERNAL_ERROR',
      message: 'Failed to rotate client secret'
    });
  }
};



