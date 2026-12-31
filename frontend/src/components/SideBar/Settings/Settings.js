// settings page. only log out for now
import React, { useEffect, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { LuLogOut } from 'react-icons/lu';
import ConfirmDialog from '../../ConfirmDialog/ConfirmDialog';
import { supabase } from '../../../supabaseClient';
import { isFichaDirty } from '../ClinicalHistory/fichaSession';
import './Settings.css';

function Settings() {
  const { fichaSession } = useOutletContext();
  const [email, setEmail] = useState('');
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setEmail(data.session?.user.email || ''));
  }, []);

  const logOut = async () => {
    // local: only this computer, not her husband's or anyone else's
    await supabase.auth.signOut({ scope: 'local' });
    // full reload so nothing loaded for this account stays in memory
    window.location.assign('/');
  };

  return (
    <div className="Settings">
      <h1>Ajustes</h1>
      <section className="settings-card">
        <div>
          <h2>Sesión</h2>
          <p>{email}</p>
        </div>
        <button type="button" onClick={() => (isFichaDirty(fichaSession) ? setAsking(true) : logOut())}>
          <LuLogOut aria-hidden="true" />
          Cerrar sesión
        </button>
      </section>
      <ConfirmDialog
        open={asking}
        variant="danger"
        title="Cambios sin guardar"
        message="La ficha tiene cambios sin guardar. Si cierras sesión ahora, se perderán."
        confirmLabel="Cerrar sesión"
        cancelLabel="Volver"
        focusCancel
        onConfirm={logOut}
        onCancel={() => setAsking(false)}
      />
    </div>
  );
}

export default Settings;
