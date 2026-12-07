import React from 'react';

export type AppSection = 'tickets' | 'admin' | 'docs';

interface TopBarProps {
  activeSection: AppSection;
  onNavigate: (section: AppSection) => void;
  onPrimaryAction: () => void;
  isAuthenticated: boolean;
}

export const TopBar: React.FC<TopBarProps> = ({
  activeSection,
  onNavigate,
  onPrimaryAction,
  isAuthenticated,
}) => {
  return (
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-purple-200/80">
      <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            onNavigate('tickets');
          }}
          className="font-display text-lg font-bold tracking-tight text-[#240B4C] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-fuchsia-600 rounded"
        >
          KCM Ticketing
        </a>

        <nav aria-label="Primary Navigation" className="hidden md:flex items-center gap-7 text-sm font-medium">
          <button
            type="button"
            onClick={() => onNavigate('tickets')}
            className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
              activeSection === 'tickets'
                ? 'border-fuchsia-600 text-[#240B4C]'
                : 'border-transparent text-slate-600 hover:text-[#240B4C]'
            }`}
          >
            Events
          </button>
          <a
            href="#register"
            onClick={() => {
              if (activeSection !== 'tickets') onNavigate('tickets');
            }}
            className="whitespace-nowrap shrink-0 py-1 border-b-2 border-transparent text-slate-600 hover:text-[#240B4C] transition-colors"
          >
            Get Tickets
          </a>
          <button
            type="button"
            onClick={() => onNavigate('admin')}
            className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
              activeSection === 'admin'
                ? 'border-fuchsia-600 text-[#240B4C]'
                : 'border-transparent text-slate-600 hover:text-[#240B4C]'
            }`}
          >
            Organizer Portal
          </button>
          <button
            type="button"
            onClick={() => onNavigate('docs')}
            className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
              activeSection === 'docs'
                ? 'border-fuchsia-600 text-[#240B4C]'
                : 'border-transparent text-slate-600 hover:text-[#240B4C]'
            }`}
          >
            Setup Guide
          </button>
        </nav>

        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={onPrimaryAction}
            className="px-4 py-2 rounded-lg bg-fuchsia-600 text-white text-sm font-semibold hover:bg-fuchsia-700 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fuchsia-600"
          >
            {activeSection === 'tickets'
              ? isAuthenticated
                ? 'Open Console'
                : 'Organizer Sign In'
              : 'Reserve Ticket'}
          </button>
        </div>
      </div>

      {/* Mobile compact secondary navigation */}
      <nav
        aria-label="Mobile Navigation"
        className="md:hidden border-t border-purple-100 px-4 py-2 flex items-center justify-around text-xs font-medium text-slate-600"
      >
        <button
          type="button"
          onClick={() => onNavigate('tickets')}
          className={`px-2 py-1 rounded whitespace-nowrap ${
            activeSection === 'tickets' ? 'text-fuchsia-700 font-semibold' : ''
          }`}
        >
          Events
        </button>
        <button
          type="button"
          onClick={() => onNavigate('admin')}
          className={`px-2 py-1 rounded whitespace-nowrap ${
            activeSection === 'admin' ? 'text-fuchsia-700 font-semibold' : ''
          }`}
        >
          Organizer Portal
        </button>
        <button
          type="button"
          onClick={() => onNavigate('docs')}
          className={`px-2 py-1 rounded whitespace-nowrap ${
            activeSection === 'docs' ? 'text-fuchsia-700 font-semibold' : ''
          }`}
        >
          Setup Guide
        </button>
      </nav>
    </header>
  );
};
