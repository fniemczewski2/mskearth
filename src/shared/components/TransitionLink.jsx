import PropTypes from 'prop-types';
import { Link, useNavigate } from 'react-router-dom';

import { navigateWithTransition } from '../lib/viewTransition.js';

/** Link z animowanym przejsciem; zwykly klik z modyfikatorem (nowa karta) dziala bez zmian. */
export default function TransitionLink({ to, state, onClick, ...rest }) {
  const navigate = useNavigate();
  return (
    <Link
      to={to}
      state={state}
      onClick={(e) => {
        onClick?.(e);
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        navigateWithTransition(navigate, to, { state });
      }}
      {...rest}
    />
  );
}

TransitionLink.propTypes = {
  to: PropTypes.string.isRequired,
  state: PropTypes.object,
  onClick: PropTypes.func,
};
