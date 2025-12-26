import React from 'react';
import { useForm } from 'react-hook-form';
import { Button } from './ui/Button';
import { Input } from './ui/Input';

const AppForm = ({ app, onSubmit, onCancel, loading = false }) => {
  const { register, handleSubmit, formState: { errors }, watch, setValue } = useForm({
    defaultValues: {
      name: app?.name || '',
      description: app?.description || '',
      iconUrl: app?.iconUrl || '',
      appUrl: app?.appUrl || '',
      ssoCallbackUrl: app?.ssoCallbackUrl || '',
      rolesAllowed: app?.rolesAllowed || ['employee'],
      category: app?.category || 'other',
      sortOrder: app?.sortOrder || 0,
      isActive: app?.isActive ?? true
    }
  });

  const watchedRoles = watch('rolesAllowed');

  const handleRoleChange = (role) => {
    const currentRoles = watchedRoles || [];
    const newRoles = currentRoles.includes(role)
      ? currentRoles.filter(r => r !== role)
      : [...currentRoles, role];
    setValue('rolesAllowed', newRoles);
  };

  // Helper function to ensure URL has protocol
  const ensureProtocol = (url) => {
    if (!url) return url;
    if (!url.match(/^https?:\/\//)) {
      return `https://${url}`;
    }
    return url;
  };

  const handleFormSubmit = (data) => {
    // Ensure URLs have proper protocol
    const processedData = {
      ...data,
      appUrl: ensureProtocol(data.appUrl),
      iconUrl: data.iconUrl ? ensureProtocol(data.iconUrl) : data.iconUrl,
      ssoCallbackUrl: data.ssoCallbackUrl ? ensureProtocol(data.ssoCallbackUrl) : data.ssoCallbackUrl
    };
    onSubmit(processedData);
  };

  const categories = [
    { value: 'productivity', label: 'Productivity' },
    { value: 'communication', label: 'Communication' },
    { value: 'development', label: 'Development' },
    { value: 'analytics', label: 'Analytics' },
    { value: 'other', label: 'Other' }
  ];

  return (
    <form onSubmit={handleSubmit(handleFormSubmit)} className="space-y-6">
      {/* App Name */}
      <div>
        <label htmlFor="name" className="block text-sm font-medium text-gray-700 mb-1">
          App Name *
        </label>
        <Input
          id="name"
          {...register('name', { 
            required: 'App name is required',
            minLength: { value: 2, message: 'Name must be at least 2 characters' },
            maxLength: { value: 50, message: 'Name cannot exceed 50 characters' }
          })}
          placeholder="Enter app name"
        />
        {errors.name && (
          <p className="mt-1 text-sm text-red-600">{errors.name.message}</p>
        )}
      </div>

      {/* Description */}
      <div>
        <label htmlFor="description" className="block text-sm font-medium text-gray-700 mb-1">
          Description
        </label>
        <textarea
          id="description"
          {...register('description', {
            maxLength: { value: 200, message: 'Description cannot exceed 200 characters' }
          })}
          rows={3}
          className="flex w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-transparent disabled:cursor-not-allowed disabled:opacity-50"
          placeholder="Enter app description (optional)"
        />
        {errors.description && (
          <p className="mt-1 text-sm text-red-600">{errors.description.message}</p>
        )}
      </div>

      {/* Icon URL */}
      <div>
        <label htmlFor="iconUrl" className="block text-sm font-medium text-gray-700 mb-1">
          Icon URL *
        </label>
        <Input
          id="iconUrl"
          type="url"
          {...register('iconUrl', { 
            required: 'Icon URL is required'
          })}
          placeholder="https://example.com/icon.png (or just example.com/icon.png)"
        />
        {errors.iconUrl && (
          <p className="mt-1 text-sm text-red-600">{errors.iconUrl.message}</p>
        )}
      </div>

      {/* App URL */}
      <div>
        <label htmlFor="appUrl" className="block text-sm font-medium text-gray-700 mb-1">
          App URL *
        </label>
        <Input
          id="appUrl"
          type="url"
          {...register('appUrl', { 
            required: 'App URL is required'
          })}
          placeholder="https://app.example.com (or just app.example.com)"
        />
        {errors.appUrl && (
          <p className="mt-1 text-sm text-red-600">{errors.appUrl.message}</p>
        )}
      </div>

      {/* SSO Callback URL */}
      <div>
        <label htmlFor="ssoCallbackUrl" className="block text-sm font-medium text-gray-700 mb-1">
          SSO Callback URL
        </label>
        <Input
          id="ssoCallbackUrl"
          type="url"
          {...register('ssoCallbackUrl')}
          placeholder="https://app.example.com/sso/callback (optional)"
        />
        <p className="mt-1 text-xs text-gray-500">
          Optional: Custom SSO callback endpoint. If not provided, SSO will use the App URL.
        </p>
        {errors.ssoCallbackUrl && (
          <p className="mt-1 text-sm text-red-600">{errors.ssoCallbackUrl.message}</p>
        )}
      </div>

      {/* Category */}
      <div>
        <label htmlFor="category" className="block text-sm font-medium text-gray-700 mb-1">
          Category
        </label>
        <select
          id="category"
          {...register('category')}
          className="flex h-10 w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-transparent"
        >
          {categories.map(category => (
            <option key={category.value} value={category.value}>
              {category.label}
            </option>
          ))}
        </select>
      </div>

      {/* Sort Order */}
      <div>
        <label htmlFor="sortOrder" className="block text-sm font-medium text-gray-700 mb-1">
          Sort Order
        </label>
        <Input
          id="sortOrder"
          type="number"
          min="0"
          {...register('sortOrder', { 
            valueAsNumber: true,
            min: { value: 0, message: 'Sort order must be non-negative' }
          })}
          placeholder="0"
        />
        {errors.sortOrder && (
          <p className="mt-1 text-sm text-red-600">{errors.sortOrder.message}</p>
        )}
      </div>

      {/* Roles Allowed */}
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-2">
          Roles Allowed *
        </label>
        <div className="space-y-2">
          {['admin', 'employee'].map(role => (
            <label key={role} className="flex items-center">
              <input
                type="checkbox"
                checked={watchedRoles?.includes(role) || false}
                onChange={() => handleRoleChange(role)}
                className="rounded border-gray-300 text-red-600 shadow-sm focus:border-red-500 focus:ring-red-500"
              />
              <span className="ml-2 text-sm text-gray-700 capitalize">{role}</span>
            </label>
          ))}
        </div>
        {errors.rolesAllowed && (
          <p className="mt-1 text-sm text-red-600">{errors.rolesAllowed.message}</p>
        )}
      </div>

      {/* Active Status */}
      <div>
        <label className="flex items-center">
          <input
            type="checkbox"
            {...register('isActive')}
            className="rounded border-gray-300 text-red-600 shadow-sm focus:border-red-500 focus:ring-red-500"
          />
          <span className="ml-2 text-sm text-gray-700">Active</span>
        </label>
      </div>

      {/* Form Actions */}
      <div className="flex justify-end space-x-3 pt-4 border-t border-gray-200">
        <Button
          type="button"
          variant="outline"
          onClick={onCancel}
          disabled={loading}
        >
          Cancel
        </Button>
        <Button
          type="submit"
          loading={loading}
        >
          {app ? 'Update App' : 'Create App'}
        </Button>
      </div>
    </form>
  );
};

export default AppForm;