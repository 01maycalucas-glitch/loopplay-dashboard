import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Users,
  UserRound,
  ShoppingCart,
  RefreshCw,
  Megaphone,
  Coins,
  FileBarChart,
  LogOut,
  ChevronLeft,
  ChevronRight,
  Globe2,
  Landmark,
  X,
  Rocket,
  BarChart3
} from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { cn } from '@/lib/utils';

interface AppSidebarProps {
  mobileOpen?: boolean;
  onClose?: () => void;
}

const menuItems = [
  { to: '/dashboard', icon: LayoutDashboard, label: 'Dashboard' },
  { to: '/agentes', icon: Users, label: 'Agentes' },
  { to: '/usuarios', icon: Users, label: 'Usuários' },
  { to: '/clientes', icon: UserRound, label: 'Clientes' },
  { to: '/remarketing', icon: Rocket, label: 'Remarketing' },
  { to: '/vendas', icon: ShoppingCart, label: 'Vendas' },
  { to: '/renovacoes', icon: RefreshCw, label: 'Renovações' },
  { to: '/trafego', icon: Megaphone, label: 'Tráfego Pago' },
  { to: '/metricas-anuncio', icon: BarChart3, label: 'Métricas Anúncio' },
  { to: '/creditos', icon: Coins, label: 'Créditos' },
  { to: '/recebimentos', icon: Landmark, label: 'Custos a Receber' },
  { to: '/relatorios', icon: FileBarChart, label: 'Relatórios' },
  { to: '/api-report', icon: Globe2, label: 'The Best API' },
];

export default function AppSidebar({ mobileOpen = false, onClose }: AppSidebarProps) {
  const [collapsed, setCollapsed] = useState(false);
  const { signOut } = useAuth();
  const location = useLocation();

  const handleNavClick = () => {
    // Fecha o menu mobile ao navegar
    if (onClose) onClose();
  };

  return (
    <>
      {/* Backdrop mobile */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/60 md:hidden"
          onClick={onClose}
        />
      )}

      {/* Sidebar */}
      <aside
        className={cn(
          'fixed left-0 top-0 z-50 h-screen bg-sidebar border-r border-sidebar-border flex flex-col transition-all duration-300',
          // Desktop: sempre visível, colapsável
          'md:translate-x-0',
          collapsed ? 'md:w-[68px]' : 'md:w-[240px]',
          // Mobile: largura fixa 240px, desliza para dentro/fora
          'w-[240px]',
          mobileOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'
        )}
      >
        {/* Logo */}
        <div className="flex items-center justify-between px-4 h-16 border-b border-sidebar-border shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-primary flex items-center justify-center shrink-0">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2z" fill="white" fillOpacity="0.15"/>
                <path d="M12 4C7.58 4 4 7.58 4 12c0 1.85.63 3.55 1.68 4.91L17.91 4.68A7.963 7.963 0 0 0 12 4z" fill="white" fillOpacity="0.25"/>
                <polygon points="10,8 10,16 17,12" fill="white"/>
              </svg>
            </div>
            {!collapsed && (
              <span className="text-sidebar-primary-foreground font-bold text-lg tracking-tight">
                Loop Play
              </span>
            )}
          </div>
          {/* Mobile: botão X para fechar | Desktop: seta para recolher */}
          <button
            onClick={onClose}
            className="md:hidden p-2 rounded-lg text-sidebar-foreground hover:bg-sidebar-accent"
          >
            <X className="w-5 h-5" />
          </button>
          <button
            onClick={() => setCollapsed(!collapsed)}
            className="hidden md:flex items-center justify-center p-2 rounded-lg text-sidebar-foreground hover:bg-sidebar-accent transition-colors"
          >
            {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
        </div>

        {/* Nav */}
        <nav className="flex-1 py-4 px-2 space-y-1 overflow-y-auto">
          {menuItems.map((item) => {
            const isActive = location.pathname === item.to;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={handleNavClick}
                className={cn(
                  'flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors',
                  isActive
                    ? 'bg-sidebar-primary text-sidebar-primary-foreground'
                    : 'text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground'
                )}
              >
                <item.icon className="w-5 h-5 shrink-0" />
                {!collapsed && <span>{item.label}</span>}
              </NavLink>
            );
          })}
        </nav>

        {/* Footer */}
        <div className="p-2 border-t border-sidebar-border space-y-1 shrink-0">
          <button
            onClick={() => signOut()}
            className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground w-full transition-colors"
          >
            <LogOut className="w-5 h-5 shrink-0" />
            {!collapsed && <span>Sair</span>}
          </button>
        </div>
      </aside>
    </>
  );
}
