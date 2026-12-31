// The persistent sidebar nav + layout shell for every page behind the auth
// guard. It also owns state that has to outlive any single page, passed down
// to every nested route through the Outlet context:
// - the lightweight patient cache (just id/name/phone), fetched once here so
//   pages needing a patient list/search don't each fetch the whole table;
// - the Ficha Clinica session (loaded patient + unsaved edits), so leaving
//   that page and coming back doesn't lose anything.
import React, { useState, useEffect, useCallback } from 'react';
import { NavLink, useNavigate, Outlet } from 'react-router-dom';
import { AiOutlineSetting } from 'react-icons/ai';
import { FaNotesMedical } from 'react-icons/fa';
import { LuCalendarDays, LuCalendarClock, LuArrowRightToLine, LuArrowLeftToLine } from 'react-icons/lu';
import './SideBar.css';
import logo from '../../assets/dentist-logo-inv.png';
import { EMPTY_FICHA_SESSION, isFichaDirty } from './ClinicalHistory/fichaSession';

// Keeps the cache in the same name order the backend returns it in, so
// patients added or renamed later still show up alphabetically in search.
function sortPatients(patients) {
  return [...patients].sort(
    (a, b) =>
      (a.nombre || '').localeCompare(b.nombre || '', 'es', { sensitivity: 'base' }) ||
      (a.apellidos || '').localeCompare(b.apellidos || '', 'es', { sensitivity: 'base' })
  );
}

function SideBar() {
  const navigate = useNavigate();
  const [expanded, setExpanded] = useState(false);

  const [patientCache, setPatientCache] = useState([]);
  const [fichaSession, setFichaSession] = useState(EMPTY_FICHA_SESSION);

  // While the Ficha has unsaved edits, a refresh or tab close triggers the
  // browser's own "leave site?" warning. Its wording can't be customized,
  // and in-app navigation doesn't need it since the session is kept here.
  const fichaDirty = isFichaDirty(fichaSession);
  useEffect(() => {
    if (!fichaDirty) return undefined;
    const handleBeforeUnload = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [fichaDirty]);

  // 'loading' | 'ready' | 'error'. Pages need to tell "no patient matches"
  // apart from "the list never loaded", or a failed load would look like an
  // empty clinic and invite re-adding patients who already exist.
  const [patientCacheStatus, setPatientCacheStatus] = useState('loading');

  const loadPatientCache = useCallback(async () => {
    setPatientCacheStatus('loading');
    try {
      const res = await fetch('http://localhost:5000/patients/minimal');
      if (!res.ok) throw new Error(`Failed to fetch patient cache (HTTP ${res.status})`);
      const data = await res.json();
      setPatientCache(data);
      setPatientCacheStatus('ready');
    } catch (error) {
      console.error('Error fetching patient cache:', error);
      setPatientCacheStatus('error');
    }
  }, []);

  useEffect(() => {
    loadPatientCache();
  }, [loadPatientCache]);

  function addPatientToCache(newPatient) {
    setPatientCache((prev) => sortPatients([...prev, newPatient]));
  }

  function updatePatientInCache(updatedPatient) {
    setPatientCache((prev) =>
      sortPatients(prev.map((p) => (p.id_pac === updatedPatient.id_pac ? updatedPatient : p)))
    );
  }

  function removePatientFromCache(idPac) {
    setPatientCache((prev) => prev.filter((p) => p.id_pac !== idPac));
  }

  const handleLogoClick = () => {
    navigate(0); // Refresh page
  };

  const toggleSidebar = () => {
    setExpanded(!expanded);
  };

  return (
    <div className="app-layout">
      <div className={`sidebar ${expanded ? 'expanded' : ''}`}>
        {/* Logo box */}
        <div className={`logo-box ${expanded ? 'expanded' : ''}`} onClick={handleLogoClick}>
          <img src={logo} alt="Logo" className={`logo-image ${expanded ? 'expanded' : ''}`} />
        </div>

        {/* Nav icons with labels */}
        <div className="nav-top">

          <NavLink to="/Month">
            {({ isActive }) => (
              <div className={`icon-wrapper ${expanded ? 'expanded' : ''}`}>
                <LuCalendarDays className={`icon ${isActive ? 'active' : ''} ${expanded ? 'expanded' : ''}`} />
                {expanded && <span className="icon-label">Calendario</span>}
              </div>
            )}
          </NavLink>

          <NavLink to="/ClinicalHistory">
            {({ isActive }) => (
              <div className={`icon-wrapper ${expanded ? 'expanded' : ''}`}>
                <FaNotesMedical className={`icon-ficha ${isActive ? 'active' : ''} ${expanded ? 'expanded' : ''}`} />
                {expanded && <span className="icon-label">Ficha Clinica</span>}
              </div>
            )}
          </NavLink>

          <NavLink to="/Appointments">
            {({ isActive }) => (
              <div className={`icon-wrapper ${expanded ? 'expanded' : ''}`}>
                <LuCalendarClock className={`icon ${isActive ? 'active' : ''} ${expanded ? 'expanded' : ''}`} />
                {expanded && <span className="icon-label">Citas</span>}
              </div>
            )}
          </NavLink>

        </div>

        <div className="nav-bottom">
          <NavLink to="/Settings">
            {({ isActive }) => (
              <div className={`icon-wrapper ${expanded ? 'expanded' : ''}`}>
                <AiOutlineSetting className={`icon ${isActive ? 'active' : ''} ${expanded ? 'expanded' : ''}`} />
                {expanded && <span className="icon-label">Ajustes</span>}
              </div>
            )}
          </NavLink>

          {/* Toggle Button */}
          <div className={`toggle-btn ${expanded ? 'expanded' : ''}`} onClick={toggleSidebar}>
            {expanded ? <LuArrowLeftToLine className="toggle-icon expanded" /> : <LuArrowRightToLine className="toggle-icon" />}
          </div>
        </div>
      </div>

      <div className={`sidebar-content ${expanded ? 'expanded' : ''}`}>
        <Outlet
          context={{
            expanded,
            patientCache,
            patientCacheStatus,
            reloadPatientCache: loadPatientCache,
            addPatientToCache,
            updatePatientInCache,
            removePatientFromCache,
            fichaSession,
            setFichaSession,
          }}
        />
      </div>
    </div>
  );
}

export default SideBar;