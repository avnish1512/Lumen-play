import React, { useEffect, useState } from 'react';
import { ControllerApp } from './controller/ControllerApp.js';
import { DisplayApp } from './display/DisplayApp.js';

function parseRoute(): { view: 'display' | 'join'; code: string } {
  if (typeof window === 'undefined') return { view: 'display', code: '' };
  const path = window.location.pathname;
  const match = path.match(/^\/j\/([A-Za-z0-9]{1,8})\/?$/i);
  if (match) {
    return { view: 'join', code: match[1].toUpperCase() };
  }
  if (path === '/join') {
    return { view: 'join', code: '' };
  }
  return { view: 'display', code: '' };
}

export const App: React.FC = () => {
  const [route, setRoute] = useState(parseRoute);

  useEffect(() => {
    const onPop = () => setRoute(parseRoute());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigateHome = () => {
    window.history.pushState({}, '', '/');
    setRoute({ view: 'display', code: '' });
  };

  const navigateJoin = (code = '') => {
    window.history.pushState({}, '', code ? `/j/${code}` : '/join');
    setRoute({ view: 'join', code });
  };

  if (route.view === 'join') {
    return <ControllerApp initialCode={route.code} onExitHome={navigateHome} />;
  }

  return <DisplayApp onOpenJoin={() => navigateJoin('')} />;
};
