// Jest mock: icon components render as plain Text (no native font loading).
// The real module chains into expo-font -> expo-asset (native), which Jest
// suites must not pull in. Name validation is bypassed (name passes through).
const React = require('react');

// Export shape mirrors @expo/vector-icons: the DEFAULT export is an Icon
// COMPONENT (not the createIconSet factory), and createIconSet(family)
// returns a component.
const makeIcon = (fixedName) =>
  function Icon({ name, size = 24, color, ...rest }) {
    const glyph = fixedName || name;
    return React.createElement('Text', { ...rest, 'data-icon': glyph, style: { fontSize: size, color } }, glyph);
  };

const Ionicons = makeIcon();
module.exports = Ionicons;
module.exports.default = Ionicons;
module.exports.createIconSet = () => makeIcon();
