/** Option 5 presentation icons. Shared agent records retain their own appearance. */
const agentIcons = Object.freeze({
  cdd: 'gear-six',
  toxic: 'crosshair',
  troubleshooter: 'magnifying-glass',
  remediation: 'arrows-clockwise',
  correlation: 'stack-simple',
  vulnerability: 'lock-simple',
  capacity: 'trend-up',
  assurance: 'check-circle',
});

export const queryAgentIcon = agentId => agentIcons[agentId] || 'list-bullets';

/** A stable optical scale for the installed Magnetic icon family. */
export default function QueryIcon({ name, size = 16, className = '', ...props }) {
  return <hbr-icon className={`query-icon${className ? ` ${className}` : ''}`} library="hbr-theme-magnetic" name={name} size={`${size}px`} data-query-icon-size={size} aria-hidden="true" {...props}/>;
}
