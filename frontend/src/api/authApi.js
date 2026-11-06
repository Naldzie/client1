import axiosInstance from './axiosInstance';

const authApi = {
  login: async ({ email, password }) => {
    const response = await axiosInstance.post('/auth/login', { email, password });
    return response.data;
  },

  // Student registration: kasama na ang department at major
  register: async ({ fullName, email, password, confirmPassword, department, major }) => {
    const response = await axiosInstance.post('/auth/register', {
      name: fullName, email, password, confirmPassword, department, major,
    });
    return response.data;
  },

  logout: async () => {
    const response = await axiosInstance.post('/auth/logout');
    return response.data;
  },

  // Forgot password (1): magpadala ng 6-digit reset code sa email
  forgotPassword: async ({ email }) => {
    const response = await axiosInstance.post('/auth/forgot-password', { email });
    return response.data;
  },

  // Forgot password (2): i-verify ang code at palitan ang password
  resetPassword: async ({ email, code, password }) => {
    const response = await axiosInstance.post('/auth/reset-password', { email, code, password });
    return response.data;
  },

  // Magpadala ulit ng code — purpose: 'email' (registration) | 'reset' (forgot password)
  resendCode: async ({ email, purpose = 'email' }) => {
    const response = await axiosInstance.post('/auth/resend-code', { email, purpose });
    return response.data;
  },

  me: async () => {
    const response = await axiosInstance.get('/auth/me');
    return response.data;
  },

  // Sariling permission set ng naka-login (ginagamit ng sidebar layouts)
  getMyPermissions: async () => {
    const response = await axiosInstance.get('/auth/my-permissions');
    return response.data;
  },

  // Profile edit: { name, email, current_password?, new_password?, major? (student lang),
  //                photo? (File), remove_photo? (true) }
  // Kapag may photo/remove_photo, multipart ang ipapadala; kung wala, JSON gaya ng dati.
  updateProfile: async (data) => {
    const { photo, remove_photo: removePhoto, ...fields } = data || {};
    if (!photo && !removePhoto) {
      const response = await axiosInstance.patch('/auth/me', fields);
      return response.data;
    }
    const formData = new FormData();
    Object.entries(fields).forEach(([key, value]) => {
      if (value !== undefined && value !== null) formData.append(key, value);
    });
    if (photo) formData.append('photo', photo);
    if (removePhoto) formData.append('remove_photo', 'true');
    const response = await axiosInstance.patch('/auth/me', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return response.data;
  },
};

export default authApi;