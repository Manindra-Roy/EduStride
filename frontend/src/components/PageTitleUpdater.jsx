import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

const PageTitleUpdater = () => {
  const location = useLocation();
  const { institution } = useAuth();

  useEffect(() => {
    const brand = institution?.name || 'EduStride';
    let title = `${brand} ERP & LMS`;
    const path = location.pathname;

    if (path === '/platform') {
      title = 'Platform Console | EduStride';
    } else if (path === '/') {
      title = `Dashboard | ${brand} ERP & LMS`;
    } else if (path.startsWith('/class/')) {
      const parts = path.split('/');
      const classLevel = parts[parts.length - 1];
      title = `Class ${classLevel || ''} Classroom | ${brand}`;
    } else if (path === '/timetable') {
      title = `Class Timetable & Master Schedule | ${brand}`;
    } else if (path === '/special-batches') {
      title = `Special Batches | ${brand}`;
    } else if (path === '/biometric-gate') {
      title = `Biometric Gate Scanner | ${brand}`;
    } else if (path === '/fees') {
      title = `Tuition Fee Ledger | ${brand}`;
    } else if (path === '/lms') {
      title = `LMS Download Center | ${brand}`;
    } else if (path === '/chats') {
      title = `Classroom Real-time Chats | ${brand}`;
    } else if (path === '/register') {
      title = `Provision Academic Users | ${brand}`;
    } else if (path === '/automations') {
      title = `System Automations & Logs | ${brand}`;
    } else if (path === '/login') {
      title = `Sign In | ${brand} ERP & LMS`;
    }

    document.title = title;
  }, [location, institution?.name]);

  return null;
};

export default PageTitleUpdater;
