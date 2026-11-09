import axiosInstance from './axiosInstance';

// In-app notifications (hal. kapag nag-upload ng review module ang instructor)
const notificationsApi = {
  list: async () => {
    const response = await axiosInstance.get('/notifications');
    return response.data; // { unread, notifications: [...] }
  },

  // ids = [] / undefined → lahat ay mamarkahang nabasa
  markRead: async (ids) => {
    const response = await axiosInstance.post('/notifications/read', ids && ids.length ? { ids } : {});
    return response.data;
  },

  // Admin: ilang review module na ang na-upload ng bawat instructor
  moduleCompliance: async () => {
    const response = await axiosInstance.get('/admin/module-compliance');
    return response.data; // { instructors, total, with_uploads }
  },
};

export default notificationsApi;
