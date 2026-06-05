import { useState } from 'react';
import { Outlet } from 'react-router-dom';
import AppSidebar from './AppSidebar';
import { Menu } from 'lucide-react';

export default function AppLayout() {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="min-h-screen bg-background">
      {/* Barra superior mobile */}
      <div className="md:hidden fixed top-0 left-0 right-0 z-30 h-14 bg-sidebar border-b border-sidebar-border flex items-center px-4 gap-3">
        <button
          onClick={() => setMobileOpen(true)}
          className="p-2 rounded-lg hover:bg-sidebar-accent text-sidebar-foreground"
        >
          <Menu className="w-5 h-5" />
        </button>
        <div className="w-7 h-7 rounded-lg bg-primary flex items-center justify-center">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
            <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2z" fill="white" fillOpacity="0.15"/>
            <path d="M12 4C7.58 4 4 7.58 4 12c0 1.85.63 3.55 1.68 4.91L17.91 4.68A7.963 7.963 0 0 0 12 4z" fill="white" fillOpacity="0.25"/>
            <polygon points="10,8 10,16 17,12" fill="white"/>
          </svg>
        </div>
        <span className="font-bold text-sidebar-primary-foreground text-base">Loop Play</span>
      </div>

      <AppSidebar mobileOpen={mobileOpen} onClose={() => setMobileOpen(false)} />

      <main className="md:ml-[240px] transition-all duration-300 pt-14 md:pt-0">
        <div className="p-2 sm:p-4 md:p-6 lg:p-8 max-w-[1600px] mx-auto">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
