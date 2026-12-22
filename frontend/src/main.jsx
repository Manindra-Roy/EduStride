import React from 'react';
import ReactDOM from 'react-dom/client';
import axios from 'axios';
import App from './App.jsx';
import './index.css';
import { installAxiosDedup } from './utils/requestDedup';
import { installAxiosMonitor, installGlobalErrorMonitor } from './utils/logger';

// Set Axios Base URL dynamically for production
axios.defaults.baseURL = import.meta.env.VITE_API_URL || '';

// Install GET request coalescing before monitoring so duplicate bursts neither hit network nor spam logs
installAxiosDedup(axios);
// Install structured DevTools monitoring (always logs warn/error; full logs in dev or via __EDUSTRIDE_MONITOR__.enable())
installAxiosMonitor(axios);
installGlobalErrorMonitor();

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
