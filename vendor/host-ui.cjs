var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __commonJS = (cb, mod) => function __require() {
  return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/client/react-jsx-runtime.cjs
var require_react_jsx_runtime = __commonJS({
  "src/client/react-jsx-runtime.cjs"(exports) {
    "use strict";
    var React = require("react");
    function normalize(props, key) {
      const next = props === null || props === void 0 ? {} : { ...props };
      if (key !== void 0 && key !== null) next.key = key;
      return next;
    }
    exports.Fragment = React.Fragment;
    exports.jsx = (type, props, key) => React.createElement(type, normalize(props, key));
    exports.jsxs = (type, props, key) => React.createElement(type, normalize(props, key));
    exports.jsxDEV = (type, props, key) => React.createElement(type, normalize(props, key));
  }
});

// src/client/host-ui-entry.js
var host_ui_entry_exports = {};
__export(host_ui_entry_exports, {
  Button: () => Button,
  Input: () => Input,
  Menu: () => Menu,
  Modal: () => Modal
});
module.exports = __toCommonJS(host_ui_entry_exports);

// node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/Button.tsx
var import_react = require("react");

// node_modules/clsx/dist/clsx.mjs
function r(e) {
  var t, f, n = "";
  if ("string" == typeof e || "number" == typeof e) n += e;
  else if ("object" == typeof e) if (Array.isArray(e)) {
    var o = e.length;
    for (t = 0; t < o; t++) e[t] && (f = r(e[t])) && (n && (n += " "), n += f);
  } else for (f in e) e[f] && (n && (n += " "), n += f);
  return n;
}
function clsx() {
  for (var e, t, f = 0, n = "", o = arguments.length; f < o; f++) (e = arguments[f]) && (t = r(e)) && (n && (n += " "), n += t);
  return n;
}
var clsx_default = clsx;

// node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/Button.module.css
var Button_default = {
  button: "Button_button",
  md: "Button_md",
  sm: "Button_sm",
  primary: "Button_primary",
  ghost: "Button_ghost",
  outline: "Button_outline",
  toolbar: "Button_toolbar",
  icon: "Button_icon"
};

// node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/Button.tsx
var import_jsx_runtime = __toESM(require_react_jsx_runtime(), 1);
var Button = (0, import_react.forwardRef)(function Button2({
  variant = "ghost",
  size = "md",
  icon,
  className,
  children,
  ...rest
}, ref) {
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("button", { ref, type: "button", className: clsx_default(Button_default.button, Button_default[variant], Button_default[size], className), ...rest, children: [
    icon != null && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: Button_default.icon, children: icon }),
    children
  ] });
});

// node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/Input.tsx
var import_react2 = require("react");

// node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/Input.module.css
var Input_default = {
  wrap: "Input_wrap",
  icon: "Input_icon",
  input: "Input_input"
};

// node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/Input.tsx
var import_jsx_runtime2 = __toESM(require_react_jsx_runtime(), 1);
var Input = (0, import_react2.forwardRef)(function Input2({ icon, className, ...rest }, ref) {
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { className: clsx_default(Input_default.wrap, className), children: [
    icon != null && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: Input_default.icon, children: icon }),
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("input", { ref, className: Input_default.input, ...rest })
  ] });
});

// node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/Modal.tsx
var import_react4 = require("react");
var import_react_dom = require("react-dom");

// node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/icons/artwork.ts
var ICON_REGULAR_STROKE = 1;
var ICON_MEDIUM_STROKE = 1.3;
var ICON_ARTWORK = {
  "package-add-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-1 -1 26 26" fill="none" stroke="currentColor" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round"><path vector-effect="non-scaling-stroke" d="M12 22V12"></path><path vector-effect="non-scaling-stroke" d="M16 17h6"></path><path vector-effect="non-scaling-stroke" d="M19 14v6"></path><path vector-effect="non-scaling-stroke" d="M21 10.535V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.729l7 4a2 2 0 0 0 2 .001l1.675-.955"></path><path vector-effect="non-scaling-stroke" d="M3.29 7 12 12l8.71-5"></path><path vector-effect="non-scaling-stroke" d="m7.5 4.27 8.997 5.148"></path></svg>` },
  "mail-unread-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round"><path vector-effect="non-scaling-stroke" d="M8.5 3.5H3C2.44772 3.5 2 3.94772 2 4.5V11.5C2 12.0523 2.44772 12.5 3 12.5H13C13.5523 12.5 14 12.0523 14 11.5V7" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M2.5 4.5L8 8.5L10.5 6.7" stroke="currentColor"></path><circle cx="12.5" cy="3.5" r="1.5" fill="currentColor"></circle></svg>` },
  "mail-read-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round"><path vector-effect="non-scaling-stroke" d="M2 6.5L7.4 2.45C7.75556 2.18333 8.24444 2.18333 8.6 2.45L14 6.5V12.5C14 13.0523 13.5523 13.5 13 13.5H3C2.44772 13.5 2 13.0523 2 12.5V6.5Z" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M2.5 7L8 10.5L13.5 7M2.5 13L6 9.5M13.5 13L10 9.5" stroke="currentColor"></path></svg>` },
  "remote-connection-outline": { size: 16, svg: () => '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 14 14" fill="none"><path d="M10.3574 5.02295C10.3574 4.18592 10.3566 3.60598 10.3086 3.16162C10.2617 2.72854 10.1758 2.49535 10.0527 2.32568C9.95376 2.18922 9.83369 2.06924 9.69727 1.97022C9.5276 1.84716 9.29444 1.76026 8.86133 1.71338C8.41698 1.6653 7.83709 1.66455 7 1.66455C6.16301 1.66455 5.58302 1.66533 5.13867 1.71338C4.70548 1.76026 4.47242 1.84714 4.30274 1.97022C4.16621 2.06926 4.04631 2.18916 3.94727 2.32568C3.82419 2.49537 3.73731 2.72843 3.69043 3.16162C3.64238 3.60597 3.6416 4.18596 3.6416 5.02295V8.97705C3.6416 9.814 3.64239 10.394 3.69043 10.8384C3.73731 11.2716 3.82419 11.5046 3.94727 11.6743C4.04634 11.8109 4.16615 11.9317 4.30274 12.0308C4.47239 12.1537 4.70575 12.2398 5.13867 12.2866C5.58302 12.3347 6.163 12.3355 7 12.3355C7.83709 12.3355 8.41698 12.3347 8.86133 12.2866C9.29443 12.2397 9.5276 12.1538 9.69727 12.0308C9.83387 11.9317 9.95365 11.8109 10.0527 11.6743C10.1757 11.5047 10.2617 11.2714 10.3086 10.8384C10.3566 10.394 10.3574 9.81403 10.3574 8.97705V5.02295ZM11.5576 8.97705C11.5576 9.78758 11.5586 10.4443 11.502 10.9683C11.444 11.5033 11.3204 11.9713 11.0244 12.3794C10.851 12.6184 10.6404 12.8281 10.4014 13.0015C9.9932 13.2975 9.52537 13.4211 8.99024 13.479C8.46635 13.5357 7.81041 13.5347 7 13.5347C6.18948 13.5347 5.53273 13.5357 5.00879 13.479C4.47385 13.4211 4.0057 13.2974 3.59766 13.0015C3.35882 12.8282 3.14886 12.6182 2.97559 12.3794C2.67961 11.9713 2.55597 11.5032 2.49805 10.9683C2.44135 10.4443 2.44238 9.78758 2.44238 8.97705V5.02295C2.44238 4.21243 2.44135 3.55568 2.49805 3.03174C2.55598 2.4968 2.67962 2.02866 2.97559 1.62061C3.14887 1.38177 3.35883 1.17182 3.59766 0.998536C4.00571 0.70257 4.47385 0.578927 5.00879 0.520997C5.53273 0.464302 6.18948 0.465333 7 0.465333C7.81041 0.465333 8.46635 0.464308 8.99024 0.520997C9.52537 0.578905 9.9932 0.702489 10.4014 0.998536C10.6404 1.17191 10.851 1.38158 11.0244 1.62061C11.3204 2.02867 11.444 2.49678 11.502 3.03174C11.5586 3.55568 11.5576 4.21243 11.5576 5.02295V8.97705Z" fill="currentColor"></path><path d="M8.75829 10.2657V11.3653H5.24071V10.2657H8.75829Z" fill="currentColor"></path></svg>' },
  "layers-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round"><path vector-effect="non-scaling-stroke" d="M8.481371 2.304371 a1.159971 1.159971 0 0 0-.962742 0 L2.547971 4.566371 a.580029 .580029 0 0 0 0 1.0614 l4.9764 2.267829 a1.159971 1.159971 0 0 0 .962829 0 l4.9764-2.262 a.580029 .580029 0 0 0 0-1.0614Z" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M2.199971 8 a.580029 .580029 0 0 0 .336429 .527829 l4.987971 2.267742 a1.159971 1.159971 0 0 0 .957 0 l4.9764-2.262 A.580029 .580029 0 0 0 13.800029 8" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M2.199971 10.899971 a.580029 .580029 0 0 0 .336429 .527829 l4.987971 2.267829 a1.159971 1.159971 0 0 0 .957 0 l4.9764-2.262 A.580029 .580029 0 0 0 13.800029 10.899971" stroke="currentColor"></path></svg>` },
  "save-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="${strokeWidth}" stroke-linejoin="round"><path d="M2.5 1.5h8l3 3v9a1 1 0 0 1-1 1h-10a1 1 0 0 1-1-1v-11a1 1 0 0 1 1-1Z"></path><path d="M4.5 1.5v4h6v-4M4 14.5v-6h7v6"></path></svg>` },
  "new-chat-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M2.37091 11.2501C1.58745 9.89288 1.32067 8.29835 1.61969 6.76006C1.91872 5.22177 2.76342 3.8433 3.99826 2.87846C5.2331 1.91362 6.77494 1.42737 8.33988 1.50925C9.90482 1.59113 11.3875 2.23562 12.5149 3.32406C13.6425 4.41269 14.3387 5.87206 14.4754 7.4334C14.612 8.99474 14.18 10.5529 13.2587 11.8209C12.3375 13.0888 10.9891 13.9813 9.46194 14.3337C8.18691 14.628 6.85895 14.5294 5.64989 14.0605C5.1712 13.8748 4.76962 13.4932 4.26534 13.3967C3.67413 13.2835 2.95257 13.5598 2.03794 14.3337" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M8 5V11" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M5 8H11" stroke="currentColor"></path></svg>` },
  "search-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M6.58727 11.8586C9.55061 11.8586 11.9529 9.45637 11.9529 6.49304C11.9529 3.5297 9.55061 1.12744 6.58727 1.12744C3.62394 1.12744 1.22168 3.5297 1.22168 6.49304C1.22168 9.45637 3.62394 11.8586 6.58727 11.8586Z" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M10.2991 10.3933L14.7783 14.8725" stroke="currentColor"></path></svg>` },
  "eye-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M1.5 8C3.36 4.41 5.52 2.63 8 2.63C10.48 2.63 12.64 4.41 14.5 8C12.64 11.59 10.48 13.37 8 13.37C5.52 13.37 3.36 11.59 1.5 8Z" stroke="currentColor"></path><circle vector-effect="non-scaling-stroke" cx="8" cy="8" r="2.25" stroke="currentColor"></circle></svg>` },
  "eye-off-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M2.25 2.25L13.75 13.75" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M6.35 3.03C6.88 2.76 7.42 2.63 8 2.63C10.48 2.63 12.64 4.41 14.5 8C13.75 9.48 12.95 10.6 12.08 11.36" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M10.28 12.81C9.54 13.19 8.78 13.37 8 13.37C5.52 13.37 3.36 11.59 1.5 8C2.26 6.49 3.08 5.36 3.97 4.6" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M6.55 6.55A2.05 2.05 0 0 0 9.45 9.45" stroke="currentColor"></path></svg>` },
  "globe-outline": { size: 14, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M7.99986 14.0887C11.3626 14.0887 14.0886 11.3627 14.0886 7.99998C14.0886 4.63727 11.3626 1.91125 7.99986 1.91125C4.63715 1.91125 1.91113 4.63727 1.91113 7.99998C1.91113 11.3627 4.63715 14.0887 7.99986 14.0887Z" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M2.34619 8H13.6538" stroke="currentColor" stroke-linecap="square"></path><path vector-effect="non-scaling-stroke" d="M7.99976 14.0889C9.23509 14.0889 10.1743 11.3629 10.1743 8.00006C10.1743 4.63739 9.23509 1.91138 7.99976 1.91138" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M7.99973 14.0889C6.76445 14.0889 5.8252 11.3629 5.8252 8.00006C5.8252 4.63739 6.76445 1.91138 7.99973 1.91138" stroke="currentColor"></path></svg>` },
  "settings-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox=".5 .5 15 15" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M8 9.75012C8.9665 9.75012 9.75 8.96662 9.75 8.00012C9.75 7.03362 8.9665 6.25012 8 6.25012C7.0335 6.25012 6.25 7.03362 6.25 8.00012C6.25 8.96662 7.0335 9.75012 8 9.75012Z" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M13.0107 7.79377C12.9505 7.89401 12.9205 7.94413 12.9205 7.99951C12.9205 8.0549 12.9505 8.10502 13.0106 8.20528L13.9849 9.83006C14.045 9.93029 14.0751 9.9804 14.0751 10.0358C14.0751 10.0911 14.045 10.1413 13.9849 10.2415L13.0037 11.8777C12.9468 11.9726 12.9184 12.0201 12.8725 12.0461C12.8267 12.072 12.7713 12.072 12.6607 12.072H10.6704C10.5598 12.072 10.5045 12.072 10.4586 12.098C10.4128 12.1239 10.3843 12.1714 10.3274 12.2662L9.33825 13.9142C9.28133 14.009 9.25287 14.0564 9.20703 14.0823C9.16118 14.1083 9.10588 14.1083 8.99529 14.1083H7.00486C6.89426 14.1083 6.83896 14.1083 6.79312 14.0823C6.74727 14.0564 6.71881 14.009 6.6619 13.9142L5.67273 12.2662C5.61581 12.1714 5.58735 12.1239 5.54151 12.098C5.49566 12.072 5.44036 12.072 5.32977 12.072H3.33945C3.2288 12.072 3.17347 12.072 3.12761 12.0461C3.08176 12.0201 3.0533 11.9726 2.9964 11.8777L2.0152 10.2415C1.9551 10.1413 1.92505 10.0911 1.92505 10.0358C1.92505 9.9804 1.9551 9.93029 2.0152 9.83006L2.98951 8.20528C3.04963 8.10502 3.07969 8.0549 3.07969 7.99951C3.07968 7.94413 3.04961 7.89401 2.98946 7.79377L2.01529 6.17011C1.95514 6.06987 1.92507 6.01975 1.92507 5.96437C1.92506 5.90899 1.95512 5.85886 2.01524 5.7586L2.9964 4.1224C3.0533 4.0275 3.08176 3.98005 3.12761 3.95408C3.17347 3.92811 3.2288 3.92811 3.33945 3.92811H5.32977C5.44036 3.92811 5.49566 3.92811 5.54151 3.90216C5.58735 3.87621 5.61581 3.82879 5.67273 3.73397L6.6619 2.08599C6.71881 1.99116 6.74727 1.94375 6.79312 1.9178C6.83896 1.89185 6.89426 1.89185 7.00486 1.89185H8.99529C9.10588 1.89185 9.16118 1.89185 9.20703 1.9178C9.25287 1.94375 9.28133 1.99116 9.33825 2.08599L10.3274 3.73397C10.3843 3.82879 10.4128 3.87621 10.4586 3.90216C10.5045 3.92811 10.5598 3.92811 10.6704 3.92811H12.6607C12.7713 3.92811 12.8267 3.92811 12.8725 3.95408C12.9184 3.98005 12.9468 4.0275 13.0037 4.1224L13.9849 5.7586C14.045 5.85886 14.0751 5.90899 14.0751 5.96437C14.0751 6.01975 14.045 6.06987 13.9849 6.17011L13.0107 7.79377Z" stroke="currentColor" stroke-miterlimit="10"></path></svg>` },
  "panel-left-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M13.5 1.5H2.5C1.94772 1.5 1.5 1.94772 1.5 2.5V13.5C1.5 14.0523 1.94772 14.5 2.5 14.5H13.5C14.0523 14.5 14.5 14.0523 14.5 13.5V2.5C14.5 1.94772 14.0523 1.5 13.5 1.5Z" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M5.5 1.5V14.5" stroke="currentColor"></path></svg>` },
  "ellipsis-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path d="M3 9C3.55228 9 4 8.55228 4 8C4 7.44772 3.55228 7 3 7C2.44772 7 2 7.44772 2 8C2 8.55228 2.44772 9 3 9Z" fill="currentColor"></path><path d="M8 9C8.55228 9 9 8.55228 9 8C9 7.44772 8.55228 7 8 7C7.44772 7 7 7.44772 7 8C7 8.55228 7.44772 9 8 9Z" fill="currentColor"></path><path d="M13 9C13.5523 9 14 8.55228 14 8C14 7.44772 13.5523 7 13 7C12.4477 7 12 7.44772 12 8C12 8.55228 12.4477 9 13 9Z" fill="currentColor"></path></svg>` },
  "plus-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M8 2V14" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M2 8H14" stroke="currentColor"></path></svg>` },
  "check-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M2.25 8.5L5.49732 11.7473C5.90519 12.1552 6.57263 12.1344 6.95426 11.7018L13.75 4" stroke="currentColor"></path></svg>` },
  "branch-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M1.01503 8.0001L5.6964 8.0001C6.41913 8.0001 6.78049 8.0001 7.12115 7.91951C7.4232 7.84804 7.71233 7.73014 7.97821 7.57C8.27809 7.38939 8.5364 7.13669 9.05303 6.63129L11.3281 4.40564" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M1.01221 7.9999L5.6964 7.9999C6.41913 7.9999 6.78049 7.9999 7.12115 8.08049C7.4232 8.15196 7.71233 8.26986 7.97821 8.43C8.27809 8.61061 8.5364 8.86331 9.05303 9.36871L11.3281 11.5944" stroke="currentColor"></path><circle vector-effect="non-scaling-stroke" cx="12.4502" cy="3.3079" r="1.56962" stroke="currentColor"></circle><circle vector-effect="non-scaling-stroke" cx="12.4502" cy="12.6921" r="1.56962" stroke="currentColor"></circle></svg>` },
  "git-branch-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M4.5 5.1V10.9" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M11.5 5.1C11.5 7.7 8.7 8.6 4.5 9.6" stroke="currentColor"></path><circle vector-effect="non-scaling-stroke" cx="4.5" cy="3.5" r="1.6" stroke="currentColor"></circle><circle vector-effect="non-scaling-stroke" cx="11.5" cy="3.5" r="1.6" stroke="currentColor"></circle><circle vector-effect="non-scaling-stroke" cx="4.5" cy="12.5" r="1.6" stroke="currentColor"></circle></svg>` },
  "chevron-down-outline": { size: 14, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="1 1 14 14" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M4 6L7.29289 9.29289C7.68342 9.68342 8.31658 9.68342 8.70711 9.29289L12 6" stroke="currentColor"></path></svg>` },
  "chevron-left-outline": { size: 14, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="1 1 14 14" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M10 4L6.70711 7.29289C6.31658 7.68342 6.31658 8.31658 6.70711 8.70711L10 12" stroke="currentColor"></path></svg>` },
  "chevron-right-outline": { size: 14, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="1 1 14 14" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M6 12L9.29289 8.70711C9.68342 8.31658 9.68342 7.68342 9.29289 7.29289L6 4" stroke="currentColor"></path></svg>` },
  "triangle-right-fill": { size: 14, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path d="M5.5 4.5C5.5 4.40714 5.52586 4.31612 5.57467 4.23713C5.62349 4.15815 5.69334 4.09431 5.77639 4.05279C5.85945 4.01126 5.95242 3.99368 6.0449 4.00202C6.13738 4.01036 6.22572 4.04429 6.3 4.1L10.967 7.6C11.0291 7.64657 11.0795 7.70697 11.1142 7.77639C11.1489 7.84582 11.167 7.92238 11.167 8C11.167 8.07762 11.1489 8.15418 11.1142 8.22361C11.0795 8.29303 11.0291 8.35343 10.967 8.4L6.3 11.9C6.22572 11.9557 6.13738 11.9896 6.0449 11.998C5.95242 12.0063 5.85945 11.9887 5.77639 11.9472C5.69334 11.9057 5.62349 11.8419 5.57467 11.7629C5.52586 11.6839 5.5 11.5929 5.5 11.5V4.5Z" fill="currentColor"></path></svg>` },
  "chevron-up-outline": { size: 14, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="1 1 14 14" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M12 10L8.70711 6.70711C8.31658 6.31658 7.68342 6.31658 7.29289 6.70711L4 10" stroke="currentColor"></path></svg>` },
  "close-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M2.5 2.5L13.5 13.5" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M13.5 2.5L2.5 13.5" stroke="currentColor"></path></svg>` },
  "close-fill": { size: 14, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="1 1 14 14" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M3.5 3.5L12.5 12.5" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M12.5 3.5L3.5 12.5" stroke="currentColor"></path></svg>` },
  "close-circle-fill": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path fill-rule="evenodd" clip-rule="evenodd" d="M15 8A7 7 0 1 1 1 8A7 7 0 1 1 15 8ZM6.409 10.652L5.348 9.591L6.939 8L5.348 6.409L6.409 5.348L8 6.939L9.591 5.348L10.652 6.409L9.061 8L10.652 9.591L9.591 10.652L8 9.061Z" fill="currentColor"></path></svg>` },
  "copy-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><rect vector-effect="non-scaling-stroke" x="1.52075" y="4.07373" width="10.3932" height="10.3932" rx="2" stroke="currentColor"></rect><path d="M11.9792 1.53296C13.36 1.53296 14.4792 2.65225 14.4792 4.03296V9.42847C14.4792 10.3756 13.9521 11.1987 13.1755 11.6228V10.3298C13.3652 10.0787 13.4792 9.7674 13.4792 9.42847V4.03296C13.4792 3.20453 12.8077 2.53296 11.9792 2.53296H6.58374C6.27966 2.53301 5.99684 2.6235 5.7605 2.77905H4.42358C4.85652 2.03463 5.66056 1.53304 6.58374 1.53296H11.9792Z" fill="currentColor"></path></svg>` },
  "refresh-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M14.5001 8C14.5 9.28552 14.1188 10.5422 13.4045 11.611C12.6903 12.6799 11.6752 13.5129 10.4875 14.0049C9.29982 14.4968 7.99295 14.6255 6.73212 14.3747C5.4713 14.124 4.31314 13.505 3.4041 12.596C2.49514 11.687 1.87614 10.5288 1.62537 9.26798C1.37459 8.00716 1.50331 6.70028 1.99525 5.51261C2.48719 4.32494 3.32025 3.30981 4.3891 2.59557C5.45795 1.88134 6.71458 1.50008 8.0001 1.5C9.9001 1.5 11.7001 2.3 13.0001 3.6L14.5001 5.1" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M14.4999 1.5V5.1H10.8999" stroke="currentColor"></path></svg>` },
  "like-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M13.537 8.12098L12.3983 12.8455C12.1818 13.7438 11.378 14.3769 10.454 14.3769L9.35595 14.3769H7.43799H5.16577C3.50892 14.3769 2.16577 13.0337 2.16577 11.3769V7.88668C2.16577 7.33439 2.61349 6.88668 3.16577 6.88668H4.02665C5.84943 6.88668 7.38083 3.28711 7.67689 2.54578C7.71259 2.45639 7.73501 2.36373 7.77922 2.27824C7.86506 2.11221 8.08228 1.87578 8.59039 2.07775C10.3291 2.76886 9.23144 6.04071 8.96955 6.75058C8.94502 6.81707 8.99495 6.88668 9.06581 6.88668H12.5648C13.2119 6.88668 13.6886 7.49192 13.537 8.12098Z" stroke="currentColor"></path></svg>` },
  "like-fill": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M13.537 8.12098L12.3983 12.8455C12.1818 13.7438 11.378 14.3769 10.454 14.3769L9.35595 14.3769H7.43799H5.16577C3.50892 14.3769 2.16577 13.0337 2.16577 11.3769V7.88668C2.16577 7.33439 2.61349 6.88668 3.16577 6.88668H4.02665C5.84943 6.88668 7.38083 3.28711 7.67689 2.54578C7.71259 2.45639 7.73501 2.36373 7.77922 2.27824C7.86506 2.11221 8.08228 1.87578 8.59039 2.07775C10.3291 2.76886 9.23144 6.04071 8.96955 6.75058C8.94502 6.81707 8.99495 6.88668 9.06581 6.88668H12.5648C13.2119 6.88668 13.6886 7.49192 13.537 8.12098Z" fill="currentColor" stroke="currentColor"></path></svg>` },
  "dislike-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M2.46302 8.06749L3.60171 3.34299C3.81822 2.44467 4.62196 1.81162 5.546 1.8116L6.64406 1.81158L8.56202 1.81158L10.8342 1.81158C12.4911 1.81158 13.8342 3.15473 13.8342 4.81158L13.8342 8.3018C13.8342 8.85408 13.3865 9.3018 12.8342 9.3018L11.9734 9.3018C10.1506 9.3018 8.61918 12.9014 8.32311 13.6427C8.28741 13.7321 8.26499 13.8247 8.22078 13.9102C8.13494 14.0763 7.91772 14.3127 7.40961 14.1107C5.67089 13.4196 6.76856 10.1478 7.03045 9.43789C7.05498 9.37141 7.00505 9.3018 6.93419 9.3018L3.43519 9.3018C2.78811 9.3018 2.31141 8.69656 2.46302 8.06749Z" stroke="currentColor"></path></svg>` },
  "dislike-fill": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M2.46302 8.06749L3.60171 3.34299C3.81822 2.44467 4.62196 1.81162 5.546 1.8116L6.64406 1.81158L8.56202 1.81158L10.8342 1.81158C12.4911 1.81158 13.8342 3.15473 13.8342 4.81158L13.8342 8.3018C13.8342 8.85408 13.3865 9.3018 12.8342 9.3018L11.9734 9.3018C10.1506 9.3018 8.61918 12.9014 8.32311 13.6427C8.28741 13.7321 8.26499 13.8247 8.22078 13.9102C8.13494 14.0763 7.91772 14.3127 7.40961 14.1107C5.67089 13.4196 6.76856 10.1478 7.03045 9.43789C7.05498 9.37141 7.00505 9.3018 6.93419 9.3018L3.43519 9.3018C2.78811 9.3018 2.31141 8.69656 2.46302 8.06749Z" fill="currentColor" stroke="currentColor"></path></svg>` },
  "share-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M14.1256 7.58723C14.3483 7.81942 14.3482 8.18589 14.1254 8.41799L8.6646 14.1077C8.53985 14.2377 8.32031 14.1494 8.32031 13.9692L8.32035 10.2039C8.32035 10.1943 8.31534 10.1864 8.30592 10.1849C8.08306 10.148 5.30067 9.7729 1.50993 13.2904C1.49711 13.3023 1.47561 13.2943 1.4757 13.2768C1.49273 9.87168 3.42001 5.07166 8.29999 5.05835C8.31103 5.05832 8.32035 5.04937 8.32035 5.03832L8.32031 2.03109C8.32031 1.85088 8.53993 1.76259 8.66466 1.89266L14.1256 7.58723Z" stroke="currentColor"></path></svg>` },
  "deliver-doc": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox=".5 .5 15 15" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M6.15479 4.91687H9.84543" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M11.8798 9.55347V2.71525C11.8798 2.37416 11.564 2.09766 11.1744 2.09766H4.82577C4.43618 2.09766 4.12036 2.37416 4.12036 2.71525V9.55347" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M2.28735 13.8022V8.84792C2.28735 8.77514 2.36262 8.72673 2.42884 8.75693L13.2936 13.7112C13.3914 13.7558 13.3596 13.9022 13.2521 13.9022H2.38735C2.33213 13.9022 2.28735 13.8575 2.28735 13.8022Z" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M7.46929 10.979L13.5783 8.7416C13.6435 8.7177 13.7126 8.76601 13.7126 8.83551L13.7125 13.8022C13.7125 13.8574 13.6678 13.9022 13.6125 13.9022H7.99999" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M6.15479 7.2395H9.05644" stroke="currentColor"></path></svg>` },
  "edit-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M8.85596 2.19971H4.19971C3.09514 2.19971 2.19971 3.09514 2.19971 4.19971V11.8003C2.19971 12.9049 3.09514 13.8003 4.19971 13.8003H11.8003C12.9049 13.8003 13.8003 12.9049 13.8003 11.8003V7.89893" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M7.7849 8.23878L13.888 2.13574" stroke="currentColor"></path></svg>` },
  "think-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox=".75 .75 14.5 14.5" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M10.2854 5.71481C12.9673 8.39663 14.1182 11.5938 12.8562 12.8559C11.5942 14.1179 8.39706 12.9669 5.71518 10.2851C3.03333 7.60323 1.88236 4.40608 3.14441 3.14403C4.40644 1.882 7.6036 3.03297 10.2854 5.71481Z" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M10.2854 10.2851C7.6036 12.9669 4.40644 14.1179 3.14441 12.8559C1.88236 11.5938 3.03333 8.39663 5.71518 5.71481C8.39706 3.03297 11.5942 1.882 12.8562 3.14403C14.1182 4.40608 12.9673 7.60323 10.2854 10.2851Z" stroke="currentColor"></path><path d="M8.86291 8.0002C8.86291 8.47549 8.47762 8.86087 8.00224 8.86087C7.52694 8.86087 7.1416 8.47549 7.1416 8.0002C7.1416 7.52485 7.52694 7.13953 8.00224 7.13953C8.47762 7.13953 8.86291 7.52485 8.86291 8.0002Z" fill="currentColor"></path></svg>` },
  "agent-preset-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path d="M6.51867 12.3282C7.29816 12.6011 8.16475 12.6514 9.02269 12.4216C9.57879 12.2726 10.0784 12.0185 10.5087 11.6888C10.7819 12.0555 11.1606 12.3304 11.5913 12.4805C10.9688 13.029 10.2149 13.4478 9.35911 13.6771C8.13946 14.0038 6.90632 13.8971 5.82126 13.4533C6.15821 13.1562 6.4021 12.7652 6.51867 12.3282ZM9.17629 2.89409C11.1101 3.34433 12.739 4.81872 13.2889 6.87043C13.4219 7.3665 13.4811 7.8649 13.4774 8.35466C13.0924 8.13213 12.6422 8.01837 12.1741 8.05276L12.1711 8.05257C12.1539 7.77199 12.109 7.48889 12.0334 7.20684C11.6363 5.72533 10.5048 4.6372 9.13549 4.22844C9.25559 3.87667 9.29214 3.49087 9.22309 3.09892C9.2108 3.02922 9.19451 2.96108 9.17629 2.89409ZM4.7311 3.89107L4.78302 4.11879C4.87648 4.4488 5.04146 4.74263 5.25579 4.98896C3.98078 6.01355 3.35848 7.72904 3.8089 9.41059C3.81828 9.44559 3.82866 9.48025 3.83885 9.51479C3.38217 9.61268 2.98548 9.84137 2.68107 10.1556C2.63414 10.022 2.5897 9.88632 2.55244 9.74726C1.93301 7.43489 2.86717 5.07173 4.71504 3.76697L4.7311 3.89107Z" fill="currentColor"></path><path vector-effect="non-scaling-stroke" d="M7.99136 5.28105C8.87501 5.28105 9.59136 4.56471 9.59136 3.68105C9.59136 2.7974 8.87501 2.08105 7.99136 2.08105C7.1077 2.08105 6.39136 2.7974 6.39136 3.68105C6.39136 4.56471 7.1077 5.28105 7.99136 5.28105Z" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M3.94009 12.9417C4.82374 12.9417 5.54009 12.2254 5.54009 11.3417C5.54009 10.458 4.82374 9.7417 3.94009 9.7417C3.05643 9.7417 2.34009 10.458 2.34009 11.3417C2.34009 12.2254 3.05643 12.9417 3.94009 12.9417Z" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M12.0851 12.9417C12.9688 12.9417 13.6851 12.2254 13.6851 11.3417C13.6851 10.458 12.9688 9.7417 12.0851 9.7417C11.2015 9.7417 10.4851 10.458 10.4851 11.3417C10.4851 12.2254 11.2015 12.9417 12.0851 12.9417Z" stroke="currentColor"></path></svg>` },
  "hub-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}" stroke-linecap="round"><circle vector-effect="non-scaling-stroke" cx="8" cy="9.35" r="2" stroke="currentColor"></circle><path vector-effect="non-scaling-stroke" d="M8 7.35V5" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M9.73 10.35L11.7 11.5" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M6.27 10.35L4.3 11.5" stroke="currentColor"></path><circle vector-effect="non-scaling-stroke" cx="8" cy="3.5" r="1.5" stroke="currentColor"></circle><circle vector-effect="non-scaling-stroke" cx="13" cy="12.25" r="1.5" stroke="currentColor"></circle><circle vector-effect="non-scaling-stroke" cx="3" cy="12.25" r="1.5" stroke="currentColor"></circle></svg>` },
  "browse-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M4.9375 5.90295H11.0625" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M4.9375 9.02991H8.27841" stroke="currentColor"></path><path d="M12.5 1.32617C13.3039 1.32617 14 1.95171 14 2.77637V13.2246C13.9996 14.0489 13.3036 14.6738 12.5 14.6738H3.5C2.69637 14.6738 2.00042 14.0489 2 13.2246V2.77637C2 1.95171 2.69613 1.32617 3.5 1.32617H12.5ZM3.5 2.32617C3.1993 2.32617 3 2.55186 3 2.77637V13.2246C3.00044 13.4489 3.19963 13.6738 3.5 13.6738H12.5C12.8004 13.6738 12.9996 13.4489 13 13.2246V2.77637C13 2.55186 12.8007 2.32617 12.5 2.32617H3.5Z" fill="currentColor"></path></svg>` },
  "context-injection-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M5 2.5H3.5C3.23478 2.5 2.98043 2.60536 2.79289 2.79289C2.60536 2.98043 2.5 3.23478 2.5 3.5V13.5C2.5 13.7652 2.60536 14.0196 2.79289 14.2071C2.98043 14.3946 3.23478 14.5 3.5 14.5H12.5C12.7652 14.5 13.0196 14.3946 13.2071 14.2071C13.3946 14.0196 13.5 13.7652 13.5 13.5V3.5C13.5 3.23478 13.3946 2.98043 13.2071 2.79289C13.0196 2.60536 12.7652 2.5 12.5 2.5H11" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M8 0.5V7.5" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M5.5 5L8 7.5L10.5 5" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M5.5 11H10.5" stroke="currentColor"></path></svg>` },
  "link-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M6.59961 9.40051C6.82779 9.6334 7.10015 9.81842 7.40074 9.94472C7.70132 10.071 8.02409 10.1361 8.35013 10.1361C8.67618 10.1361 8.99894 10.071 9.29953 9.94472C9.60011 9.81842 9.87247 9.6334 10.1007 9.40051L12.9015 6.59967C13.3658 6.13541 13.6266 5.50572 13.6266 4.84915C13.6266 4.19258 13.3658 3.56289 12.9015 3.09863C12.4372 2.63436 11.8075 2.37354 11.151 2.37354C10.4944 2.37354 9.86472 2.63436 9.40045 3.09863L9.05034 3.44873" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M9.40051 6.59959C9.17233 6.3667 8.89997 6.18169 8.59939 6.05538C8.2988 5.92907 7.97603 5.86401 7.64999 5.86401C7.32395 5.86401 7.00118 5.92907 6.70059 6.05538C6.40001 6.18169 6.12765 6.3667 5.89946 6.59959L3.09863 9.40043C2.63436 9.8647 2.37354 10.4944 2.37354 11.151C2.37354 11.8075 2.63436 12.4372 3.09863 12.9015C3.56289 13.3657 4.19258 13.6266 4.84915 13.6266C5.50572 13.6266 6.13541 13.3657 6.59967 12.9015L6.94978 12.5514" stroke="currentColor"></path></svg>` },
  "right-up-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path d="M11.7256 2.77441C12.5538 2.77469 13.2256 3.44616 13.2256 4.27441V10.1416H12.2256V4.27441C12.2256 3.99844 12.0015 3.77469 11.7256 3.77441H5.7207V2.77441H11.7256Z" fill="currentColor"></path><path vector-effect="non-scaling-stroke" d="M2.77441 13.2255L12.3756 3.62427" stroke="currentColor"></path></svg>` },
  "enhance-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M1.98486 2.95374H14.0151" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M1.98486 6.31787H14.0151" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M1.98486 9.68213H14.0151" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M1.98486 13.0463H8.4627" stroke="currentColor"></path></svg>` },
  "trash-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M1.28149 3.88831H14.7187" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M5.41602 3.88833V2.47962C5.41602 2.29282 5.52492 2.11366 5.71876 1.98157C5.9126 1.84948 6.17551 1.77527 6.44964 1.77527H9.55053C9.82466 1.77527 10.0876 1.84948 10.2814 1.98157C10.4753 2.11366 10.5842 2.29282 10.5842 2.47962V3.88833" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M2.57349 3.88831L3.19366 13.2943C3.21937 13.5502 3.33952 13.7872 3.53065 13.9593C3.72178 14.1313 3.97016 14.2259 4.22729 14.2246H11.7728C12.0299 14.2259 12.2783 14.1313 12.4694 13.9593C12.6605 13.7872 12.7807 13.5502 12.8064 13.2943L13.4266 3.88831" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M6.44946 6.98926V11.1238" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M9.55054 6.98926V11.1238" stroke="currentColor"></path></svg>` },
  "warning-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M8 14.5C11.5899 14.5 14.5 11.5899 14.5 8C14.5 4.41015 11.5899 1.5 8 1.5C4.41015 1.5 1.5 4.41015 1.5 8C1.5 11.5899 4.41015 14.5 8 14.5Z" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M8 4.29199V9.79199" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M8 10.708V11.708" stroke="currentColor"></path></svg>` },
  "check-circle-fill": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><circle vector-effect="non-scaling-stroke" cx="8" cy="8" r="6.5" stroke="currentColor"></circle><path vector-effect="non-scaling-stroke" d="M4.5 8L7 10.5L11.5 6" stroke="currentColor" stroke-linejoin="round"></path></svg>` },
  "warning-triangle-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M6.87 2.6a1.33 1.33 0 0 1 2.26 0l5.34 9.33A1.33 1.33 0 0 1 13.33 14H2.67a1.33 1.33 0 0 1-1.14-2.07Z" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M8 6v3m0 2.33h.01" stroke="currentColor"></path></svg>` },
  "user-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><circle vector-effect="non-scaling-stroke" cx="8" cy="4.5" r="2.75" stroke="currentColor"></circle><path vector-effect="non-scaling-stroke" d="M1.5 14C1.5 10.75 4.75 9.5 8 9.5C11.25 9.5 14.5 10.75 14.5 14" stroke="currentColor"></path></svg>` },
  // Users has inset contours in the 16px box; only coordinates, never stroke widths, carry the inset.
  "users-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M6.18 8.2275C7.5620898 8.2275 8.6825 7.1070898 8.6825 5.725C8.6825 4.3429102 7.5620898 3.2225 6.18 3.2225C4.7979102 3.2225 3.6775 4.3429102 3.6775 5.725C3.6775 7.1070898 4.7979102 8.2275 6.18 8.2275Z" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M1.63 13.915C1.63 11.185 3.905 10.0475 6.18 10.0475C8.455 10.0475 10.73 11.185 10.73 13.915" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M10.275 3.359C11.3215 3.7685 12.0495 4.6785 12.0495 5.725C12.0495 6.7715 11.3215 7.6815 10.275 8.091" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M12.004 10.366C13.369 11.003 14.37 12.186 14.37 13.915" stroke="currentColor"></path></svg>` },
  "paper-plane-outline": { size: 14, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 .5 15 15" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M4.74024 9.11029L1.82882 7.79865C1.75022 7.76323 1.75026 7.65161 1.82889 7.61626L12.9665 2.60943C13.0354 2.57846 13.1125 2.63213 13.1073 2.70749L12.3914 13.1388C12.3864 13.2117 12.3073 13.2548 12.2433 13.2194L6.12677 9.83657" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M8.44336 11.0825L6.2832 13.2843C6.22048 13.3482 6.11182 13.3038 6.11182 13.2143V9.86772C6.11182 9.84165 6.122 9.8166 6.1402 9.79793L12.972 2.78748" stroke="currentColor"></path></svg>` },
  "stop-fill": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path d="M12.5 2.5H3.5C2.94772 2.5 2.5 2.94772 2.5 3.5V12.5C2.5 13.0523 2.94772 13.5 3.5 13.5H12.5C13.0523 13.5 13.5 13.0523 13.5 12.5V3.5C13.5 2.94772 13.0523 2.5 12.5 2.5Z" fill="currentColor"></path></svg>` },
  "paperclip-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M12.75 4.5V9.5C12.75 10.7598 12.2496 11.968 11.3588 12.8588C10.468 13.7496 9.25978 14.25 8 14.25C6.74022 14.25 5.53204 13.7496 4.64124 12.8588C3.75045 11.968 3.25 10.7598 3.25 9.5V5C3.25 4.13805 3.59241 3.3114 4.2019 2.7019C4.8114 2.09241 5.63805 1.75 6.5 1.75C7.36195 1.75 8.1886 2.09241 8.7981 2.7019C9.40759 3.3114 9.75 4.13805 9.75 5V9.5C9.75 9.96413 9.56563 10.4092 9.23744 10.7374C8.90925 11.0656 8.46413 11.25 8 11.25C7.53587 11.25 7.09075 11.0656 6.76256 10.7374C6.43437 10.4092 6.25 9.96413 6.25 9.5V5.5" stroke="currentColor"></path></svg>` },
  "loading-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M12.596 12.596C11.687 13.5049 10.5288 14.1239 9.26798 14.3747C8.00716 14.6255 6.70028 14.4968 5.51261 14.0048C4.32494 13.5129 3.30981 12.6798 2.59557 11.611C1.88134 10.5421 1.50008 9.2855 1.5 7.99998C1.50008 6.71446 1.88134 5.45783 2.59557 4.38898C3.30981 3.32013 4.32494 2.48707 5.51261 1.99513C6.70028 1.50319 8.00716 1.37447 9.26798 1.62524C10.5288 1.87602 11.687 2.49502 12.596 3.40398" stroke="currentColor"></path></svg>` },
  "download-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M8 1.95317V10.0469" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M4.25 6.29688L8 10.0469L11.75 6.29688" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M1.5 10.0469V13.158C1.5 13.3937 1.60536 13.6198 1.79289 13.7865C1.98043 13.9532 2.23478 14.0469 2.5 14.0469H13.5C13.7652 14.0469 14.0196 13.9532 14.2071 13.7865C14.3946 13.6198 14.5 13.3937 14.5 13.158V10.0469" stroke="currentColor"></path></svg>` },
  "upload-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M8 10.0469V1.95317" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M4.25 5.70317L8 1.95317L11.75 5.70317" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M1.5 10.0469V13.158C1.5 13.3937 1.60536 13.6198 1.79289 13.7865C1.98043 13.9532 2.23478 14.0469 2.5 14.0469H13.5C13.7652 14.0469 14.0196 13.9532 14.2071 13.7865C14.3946 13.6198 14.5 13.3937 14.5 13.158V10.0469" stroke="currentColor"></path></svg>` },
  "arrow-big-up-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="1.5 1.5 13 13" fill="none" stroke="currentColor" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M5.707 10.5V8.5H2.65L8 2.5L13.35 8.5H10.293V10.5H5.707Z"></path><path vector-effect="non-scaling-stroke" d="M5.8 13.5H10.2"></path></svg>` },
  "enable-fill": { size: 16, svg: () => '<svg xmlns="http://www.w3.org/2000/svg" viewBox="1.5 1.5 21 21" fill="none" stroke="currentColor" stroke-width="0.8" stroke-linejoin="round"><path fill="currentColor" d="M7.5293 6.6753C7.4768 6.1289 7.93 5.5686 8.2591 5.1793C9.4352 3.7881 11.4391 3.4072 13.1357 3.8975C14.8636 4.3969 15.6263 6.1291 16.3908 7.5952C16.7531 8.2899 17.1769 9.046 17.192 9.8503C17.2016 10.3559 17.0174 10.8474 16.8836 11.3278C16.7224 11.9066 16.5861 12.492 16.4251 13.0709C16.2667 13.6401 16.123 14.2132 15.9905 14.789C15.9285 15.0588 15.9047 15.4386 15.6935 15.6439C15.513 15.8194 15.0838 15.8597 14.9405 15.612C14.8754 15.4993 14.8944 15.3457 14.9104 15.2233C14.9609 14.836 15.1134 14.4683 15.2129 14.0925C15.3641 13.5216 15.468 12.9393 15.6165 12.3677C15.8183 11.5913 16.1325 10.8153 16.1226 10.0009C16.1145 9.3273 15.8148 8.735 15.5423 8.1362C15.1976 7.3788 14.8793 6.5984 14.3688 5.9332C13.346 4.6009 11.4366 4.2748 9.9722 5.0491C9.5702 5.2617 9.2086 5.5486 8.9369 5.915C8.7018 6.2322 8.5339 6.6242 8.2368 6.8912C7.9879 7.1149 7.5664 7.0613 7.5293 6.6753Z"></path><path fill="currentColor" d="M2.5 16.0045C2.4975 15.4986 2.6118 14.9976 2.796 14.5281C2.9561 14.1201 3.1332 13.7071 3.3889 13.3487C3.9708 12.5335 4.7991 11.8852 5.6966 11.4508C6.7026 10.9639 7.7951 10.6875 8.8342 10.2833C9.7088 9.9431 10.583 9.5924 11.4633 9.2689C11.8194 9.138 12.3539 9.087 12.3671 9.6097C12.3746 9.9082 12.0883 10.0737 11.8499 10.1857C11.2716 10.4574 10.6251 10.5751 10.0281 10.8025C7.9055 11.6114 5.1916 12.1834 3.9687 14.3068C3.0821 15.846 3.6354 17.914 5.1517 18.8293C5.5891 19.0933 6.0771 19.2449 6.5878 19.2658C7.0444 19.2845 7.5142 19.1994 7.9669 19.2808C8.2967 19.34 8.573 19.6646 8.3172 19.9862C8.1705 20.1707 7.9162 20.2465 7.6939 20.2851C7.214 20.3682 6.6927 20.3249 6.2137 20.2523C4.143 19.9385 2.5102 18.1106 2.5 16.0045Z"></path><path fill="currentColor" d="M7.7521 15.2566C7.7348 14.9058 8.0608 14.7424 8.3758 14.8098C8.6525 14.869 8.9063 15.0919 9.1296 15.2537C9.2262 15.3236 9.3219 15.3947 9.4178 15.4655C9.5373 15.5537 9.6571 15.6416 9.779 15.7264C10.7317 16.3896 11.6998 17.0316 12.6629 17.6796C13.3414 18.1363 13.9912 18.6894 14.7556 18.9983C15.3469 19.2371 15.9933 19.3101 16.6266 19.3141C18.2883 19.3247 20.1093 18.4754 20.4423 16.6913C20.4971 16.3975 20.5055 16.096 20.4738 15.799C20.4187 15.2827 20.1432 14.8767 19.8932 14.438C19.7731 14.2272 19.6168 13.9335 19.7602 13.6945C20.0411 13.2263 20.6304 13.6868 20.8304 13.9591C21.3432 14.6572 21.5604 15.6291 21.48 16.4825C21.4402 16.9044 21.3379 17.3211 21.1768 17.713C20.2112 20.0617 17.1905 20.7486 14.9423 20.0677C13.4591 19.6184 12.2632 18.5629 10.9966 17.7177C10.1888 17.1787 9.3946 16.6198 8.5861 16.0819C8.304 15.8942 7.7718 15.6544 7.7521 15.2566Z"></path></svg>' },
  "disable-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0.5 0.5 15 15" fill="none" stroke="currentColor" stroke-width="${strokeWidth}"><circle vector-effect="non-scaling-stroke" cx="8" cy="8" r="6"></circle><path vector-effect="non-scaling-stroke" d="M5.667 8H10.333"></path></svg>` },
  "play-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M8 14.5C11.5899 14.5 14.5 11.5899 14.5 8C14.5 4.41015 11.5899 1.5 8 1.5C4.41015 1.5 1.5 4.41015 1.5 8C1.5 11.5899 4.41015 14.5 8 14.5Z" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M10.3329 7.91346C10.3996 7.95195 10.3996 8.04818 10.3329 8.08667L6.78304 10.1362C6.71638 10.1747 6.63304 10.1266 6.63304 10.0496L6.63304 5.95055C6.63304 5.87357 6.71638 5.82546 6.78304 5.86395L10.3329 7.91346Z" stroke="currentColor"></path></svg>` },
  "pause-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M8 14.5C11.5899 14.5 14.5 11.5899 14.5 8C14.5 4.41015 11.5899 1.5 8 1.5C4.41015 1.5 1.5 4.41015 1.5 8C1.5 11.5899 4.41015 14.5 8 14.5Z" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M6.5 5V11" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M9.5 5V11" stroke="currentColor"></path></svg>` },
  "speaker-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M2 5H4.1L7.47 1.88C7.77 1.6 8.2 1.8 8.2 2.2V13.8C8.2 14.2 7.77 14.4 7.47 14.12L4.1 11H2C1.72 11 1.5 10.78 1.5 10.5V5.5C1.5 5.22 1.72 5 2 5Z" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M10.46 5.91C11.91 6.93 11.91 9.07 10.46 10.09" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M12.01 3.7C15 5.79 15 10.21 12.01 12.3" stroke="currentColor"></path></svg>` },
  "fullscreen-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path d="M2.33154 9.40576V13.1685C2.3318 13.4444 2.55556 13.6685 2.83154 13.6685H6.49463V14.6685H2.83154C2.00328 14.6685 1.3318 13.9967 1.33154 13.1685V9.40576H2.33154ZM13.1685 1.33154C13.9964 1.33199 14.6683 2.00352 14.6685 2.83154V6.40576H13.6685V2.83154C13.6683 2.5558 13.4441 2.33199 13.1685 2.33154H9.49463V1.33154H13.1685Z" fill="currentColor"></path><path vector-effect="non-scaling-stroke" d="M9.4292 6.57077L13.914 2.08594" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M6.57077 9.4292L2.08594 13.914" stroke="currentColor"></path></svg>` },
  "code-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M6.27612 1.5L4.52612 14.5" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M11.4739 1.5L9.72388 14.5" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M2.39868 5.5H14.0681" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M1.93188 10.5H13.6013" stroke="currentColor"></path></svg>` },
  "cordis-plugin-outline": { size: 14, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-.5 -.5 17 17" fill="none" stroke-width="${strokeWidth}"><path d="M3.16143 6.59068L1.75205 8.00006L3.10619 9.35419L2.39908 10.0613L0.832948 8.49517C0.559581 8.2218 0.559582 7.77831 0.832948 7.50494L2.45432 5.88357L3.16143 6.59068ZM8.49511 15.1671C8.22176 15.4405 7.77826 15.4404 7.50489 15.1671L5.93461 13.5968L6.64172 12.8897L8 14.248L9.40938 12.8386L10.1165 13.5457L8.49511 15.1671ZM15.1671 7.50494C15.4403 7.7782 15.4401 8.22179 15.1671 8.49517L13.652 10.0102L12.9449 9.30309L14.248 8.00006L12.8897 6.64178L13.5968 5.93467L15.1671 7.50494ZM9.35414 3.10624L8 1.7521L6.69696 3.05514L5.98986 2.34803L7.50489 0.833003C7.77828 0.559981 8.22186 0.559752 8.49511 0.833003L10.0612 2.39913L9.35414 3.10624Z" fill="currentColor"></path><circle vector-effect="non-scaling-stroke" cx="8" cy="8" r="1.76221" stroke="currentColor"></circle></svg>` },
  "api-outline": { size: 14, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M2 3L7 8L2 13" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M9 13H14" stroke="currentColor"></path></svg>` },
  "personalization-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path d="M3.25 7.16357C3.20417 7.32247 3.17778 7.48993 3.17773 7.66357C3.17773 7.83698 3.20336 8.00486 3.24902 8.16357H1.85742V7.16357H3.25ZM14.1426 8.16357H6.71484C6.76052 8.00485 6.78613 7.837 6.78613 7.66357C6.78609 7.48991 6.75971 7.32249 6.71387 7.16357H14.1426V8.16357Z" fill="currentColor"></path><path d="M9.1377 11.9092C9.08596 12.0666 9.05668 12.2344 9.05664 12.4092C9.05664 12.5838 9.08606 12.7518 9.1377 12.9092H1.85742V11.9092H9.1377ZM14.1426 12.9092H12.1816C12.2332 12.7519 12.2617 12.5838 12.2617 12.4092C12.2617 12.2345 12.2333 12.0666 12.1816 11.9092H14.1426V12.9092Z" fill="currentColor"></path><path d="M9.1123 3.09106C9.06138 3.24865 9.03324 3.41653 9.0332 3.59106C9.0332 3.76549 9.06148 3.93355 9.1123 4.09106H1.85742V3.09106H9.1123ZM14.1426 4.09106H12.207C12.2578 3.93358 12.2861 3.76545 12.2861 3.59106C12.2861 3.41657 12.2579 3.24862 12.207 3.09106H14.1426V4.09106Z" fill="currentColor"></path><circle vector-effect="non-scaling-stroke" cx="4.97065" cy="7.66401" r="1.35151" stroke="currentColor"></circle><circle vector-effect="non-scaling-stroke" cx="10.6596" cy="12.4091" r="1.35151" stroke="currentColor"></circle><circle vector-effect="non-scaling-stroke" cx="10.6596" cy="3.59101" r="1.35151" stroke="currentColor"></circle></svg>` },
  "project-add-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path d="M5.54492 2.06738C5.91034 2.06754 6.26318 2.20149 6.53711 2.44336L7.94043 3.68164V4.7998C7.71462 4.74105 7.50367 4.63139 7.32617 4.47461L5.87598 3.19238C5.78477 3.11185 5.66658 3.06754 5.54492 3.06738H2.94922C2.67322 3.06738 2.44946 3.29145 2.44922 3.56738V12.4326C2.44927 12.7087 2.67311 12.9326 2.94922 12.9326H12.9326C13.2086 12.9325 13.4326 12.7086 13.4326 12.4326V8.53613H14.4326V12.4326C14.4326 13.2609 13.7609 13.9325 12.9326 13.9326H2.94922C2.12083 13.9326 1.44927 13.261 1.44922 12.4326V3.56738C1.44946 2.73916 2.12094 2.06738 2.94922 2.06738H5.54492Z" fill="currentColor"></path><path vector-effect="non-scaling-stroke" d="M9.75977 4.50208H14.5509" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M12.1492 6.89758L12.1492 2.10642" stroke="currentColor"></path></svg>` },
  "folder-open-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M12.3994 13.5986H2.04956C1.49728 13.5986 1.04956 13.1509 1.04956 12.5986V3.40137C1.04956 2.84908 1.49728 2.40137 2.04956 2.40137H4.76632C5.01016 2.40137 5.24561 2.49046 5.42836 2.6519L6.94088 3.98799C7.12364 4.14943 7.35908 4.23852 7.60293 4.23852H12.3994C12.9517 4.23852 13.3994 4.68624 13.3994 5.23852V7.16991" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M2.55911 7.93683C2.67584 7.49906 3.07229 7.19446 3.52536 7.19446H13.6491C14.3061 7.19446 14.7846 7.81725 14.6153 8.45209L13.4411 12.856C13.3244 13.2938 12.9279 13.5984 12.4748 13.5984H2.35113C1.69411 13.5984 1.21562 12.9756 1.38489 12.3407L2.55911 7.93683Z" stroke="currentColor"></path></svg>` },
  "folder-open": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path d="M2.55912 7.93683C2.67584 7.49906 3.0723 7.19446 3.52536 7.19446H13.6491C14.3061 7.19446 14.7846 7.81725 14.6153 8.45209L13.4411 12.856C13.3244 13.2938 12.9279 13.5984 12.4748 13.5984H2.35113C1.69411 13.5984 1.21562 12.9756 1.38489 12.3407L2.55912 7.93683Z" fill="currentColor" opacity="0.16"></path><path d="M13.6491 6.69446C14.6346 6.69453 15.3522 7.62895 15.0983 8.58118L13.9245 12.9845C13.7494 13.6412 13.1539 14.0988 12.4743 14.0988H2.35126C1.36574 14.0988 0.648153 13.1643 0.902044 12.212L2.07587 7.80774C2.25102 7.15128 2.84567 6.69455 3.52509 6.69446H13.6491ZM3.52509 7.69446C3.29865 7.69455 3.10004 7.84674 3.04169 8.06555L1.86786 12.4698C1.78345 12.7872 2.02285 13.0988 2.35126 13.0988H12.4743C12.7007 13.0988 12.8992 12.9463 12.9577 12.7277L14.1325 8.32336C14.2171 8.00598 13.9776 7.69453 13.6491 7.69446H3.52509Z" fill="currentColor"></path><path d="M4.7666 1.90137C5.13227 1.90144 5.48571 2.03525 5.75977 2.27734L7.27246 3.61328C7.36379 3.69382 7.48174 3.73828 7.60352 3.73828H12.3994C13.2276 3.73841 13.8993 4.41005 13.8994 5.23828V6.7168C13.8183 6.70327 13.735 6.69436 13.6494 6.69434H12.8994V5.23828C12.8993 4.96233 12.6754 4.73841 12.3994 4.73828H7.60352C7.23781 4.73828 6.88446 4.60438 6.61035 4.3623L5.09766 3.02637C5.00636 2.94576 4.88838 2.90144 4.7666 2.90137H2.0498C1.77366 2.90137 1.5498 3.12523 1.5498 3.40137V9.78223L0.902344 12.2119C0.648452 13.1642 1.36604 14.0986 2.35156 14.0986H2.0498C1.2214 14.0986 0.549838 13.427 0.549805 12.5986V3.40137C0.549805 2.57294 1.22138 1.90137 2.0498 1.90137H4.7666Z" fill="currentColor"></path></svg>` },
  "folder-close": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M1.50439 3.11059C1.50439 2.55831 1.95211 2.1106 2.50439 2.1106H5.43389C5.67773 2.1106 5.91318 2.19969 6.09593 2.36113L7.71649 3.79265C7.89924 3.95409 8.1347 4.04319 8.3785 4.04319H13.4958C14.0481 4.04319 14.4958 4.4909 14.4958 5.04319V12.8894C14.4958 13.4417 14.0481 13.8894 13.4958 13.8894H2.50439C1.95211 13.8894 1.50439 13.4417 1.50439 12.8894V4.04319V3.11059Z" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M3.63501 7.66614H12.3647" stroke="currentColor"></path></svg>` },
  "tree-corner": { size: 10, aspect: [8, 10], svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 11" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M0.5 0V7C0.5 7.79565 0.81607 8.55871 1.37868 9.12132C1.94129 9.68393 2.70435 10 3.5 10H8.5" stroke="currentColor"></path></svg>` },
  "light-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M8.00007 11.8117C10.1052 11.8117 11.8117 10.1052 11.8117 8.00007C11.8117 5.89499 10.1052 4.18848 8.00007 4.18848C5.89499 4.18848 4.18848 5.89499 4.18848 8.00007C4.18848 10.1052 5.89499 11.8117 8.00007 11.8117Z" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M13.3899 8H15.1499" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M11.8115 11.8115L13.0556 13.0556" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M8 13.3901V15.1501" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M4.18868 11.8115L2.94458 13.0556" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M2.6101 8H0.850098" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M4.18868 4.18856L2.94458 2.94446" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M8 2.6101V0.850098" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M11.8115 4.18856L13.0556 2.94446" stroke="currentColor"></path></svg>` },
  "dark-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M14.1127 8.70663C14.2576 8.60602 14.4627 8.71355 14.4386 8.88834C14.2901 9.96567 13.8731 10.9912 13.2229 11.8692C12.479 12.8735 11.4613 13.6421 10.2917 14.0829C9.1222 14.5236 7.85038 14.6179 6.62865 14.3543C5.40692 14.0907 4.28709 13.4805 3.40332 12.5967C2.51955 11.7129 1.90931 10.5931 1.64572 9.37135C1.38212 8.14962 1.47635 6.87779 1.91711 5.70825C2.35787 4.5387 3.12647 3.52103 4.13083 2.77714C5.00878 2.12689 6.03433 1.70994 7.11166 1.5614C7.28645 1.5373 7.39397 1.74238 7.29337 1.88734C6.68703 2.76099 6.37885 3.81241 6.42313 4.88345C6.47392 6.11194 6.98471 7.27645 7.85413 8.14587C8.72355 9.01529 9.88805 9.52608 11.1166 9.57687C12.1876 9.62114 13.239 9.31296 14.1127 8.70663Z" stroke="currentColor"></path></svg>` },
  "followsystem-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M13.5 2.5H2.5C1.94772 2.5 1.5 2.94772 1.5 3.5V11.5C1.5 12.0523 1.94772 12.5 2.5 12.5H13.5C14.0523 12.5 14.5 12.0523 14.5 11.5V3.5C14.5 2.94772 14.0523 2.5 13.5 2.5Z" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M5 14.5H11" stroke="currentColor"></path></svg>` },
  "data-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><ellipse vector-effect="non-scaling-stroke" cx="7" cy="4" rx="5.5" ry="2" stroke="currentColor"></ellipse><path vector-effect="non-scaling-stroke" d="M1.5 4V12C1.5 13.1 4 14 7 14H8.5M12.5 4V8M1.5 8C1.5 9.1 4 10 7 10H8.5" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M12.8936 10.0361L13.2061 10.5566C13.2296 10.5959 13.2651 10.6562 13.3027 10.707C13.3469 10.7666 13.4148 10.8431 13.5195 10.9023C13.6244 10.9617 13.725 10.9801 13.7988 10.9873C13.8619 10.9934 13.9318 10.9932 13.9775 10.9932H14.6162L14.8896 11.4502L14.5947 11.9443C14.5698 11.9859 14.5312 12.0483 14.5029 12.1084C14.4781 12.1611 14.4514 12.2312 14.4395 12.3164L14.4326 12.4072L14.4395 12.4971C14.4514 12.5825 14.4781 12.6532 14.5029 12.7061C14.5312 12.7661 14.5689 12.8287 14.5938 12.8701L14.8896 13.3633L14.6162 13.8213H13.9775C13.9318 13.8213 13.8619 13.821 13.7988 13.8271C13.7433 13.8326 13.6728 13.8442 13.5967 13.875L13.5195 13.9121C13.4148 13.9714 13.3469 14.0478 13.3027 14.1074C13.265 14.1583 13.2296 14.2186 13.2061 14.2578L12.8936 14.7783H12.3115L11.999 14.2578C11.9755 14.2186 11.9401 14.1583 11.9023 14.1074C11.8693 14.0628 11.823 14.0083 11.7578 13.959L11.6855 13.9121L11.6074 13.875C11.5316 13.8445 11.4615 13.8325 11.4062 13.8271C11.3432 13.821 11.2733 13.8213 11.2275 13.8213H10.5889L10.3135 13.3633L10.6104 12.8701C10.6352 12.8287 10.6739 12.7661 10.7021 12.7061C10.7352 12.6357 10.7724 12.534 10.7725 12.4072C10.7724 12.2804 10.7352 12.1788 10.7021 12.1084C10.6739 12.0483 10.6353 11.9859 10.6104 11.9443L10.3135 11.4502L10.5889 10.9932H11.2275C11.2733 10.9932 11.3432 10.9934 11.4062 10.9873C11.4801 10.9801 11.5808 10.9616 11.6855 10.9023C11.7903 10.843 11.8582 10.7666 11.9023 10.707C11.94 10.6562 11.9755 10.5959 11.999 10.5566L12.3115 10.0361H12.8936Z" stroke="currentColor" stroke-miterlimit="10"></path></svg>` },
  "database-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M13.1967 5.1869C13.7232 4.77378 14.0003 4.30517 14.0001 3.82819C14.0003 3.3512 13.7232 2.88259 13.1967 2.46947C12.6702 2.05635 11.9128 1.71328 11.0006 1.47475C10.0885 1.23621 9.05371 1.11062 8.00039 1.1106C6.94707 1.11057 5.9123 1.23612 5.00009 1.47461C4.08742 1.71301 3.32948 2.05604 2.80249 2.46919C2.2755 2.88235 1.99805 3.35106 1.99805 3.82819C1.99805 4.30531 2.2755 4.77402 2.80249 5.18718C3.32948 5.60033 4.08742 5.94336 5.00009 6.18176C5.9123 6.42025 6.94707 6.5458 8.00039 6.54578C9.05371 6.54575 10.0885 6.42016 11.0006 6.18163C11.9128 5.94309 12.6702 5.60002 13.1967 5.1869Z" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M2 3.80371V11.7848" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M14 3.80371V11.7848" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M2 7.81396C2 8.60524 2.63214 9.36411 3.75736 9.92363C4.88258 10.4832 6.4087 10.7975 8 10.7975C9.5913 10.7975 11.1174 10.4832 12.2426 9.92363C13.3679 9.36411 14 8.60524 14 7.81396" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M2 11.7847C2 12.6081 2.63214 13.3977 3.75736 13.98C4.88258 14.5622 6.4087 14.8893 8 14.8893C9.5913 14.8893 11.1174 14.5622 12.2426 13.98C13.3679 13.3977 14 12.6081 14 11.7847" stroke="currentColor"></path></svg>` },
  "clock-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><circle vector-effect="non-scaling-stroke" cx="8" cy="8" r="6.5" stroke="currentColor"></circle><path vector-effect="non-scaling-stroke" d="M8 4V8.5L11 10" stroke="currentColor"></path></svg>` },
  "gauge-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M3.4041 13.096C2.49514 12.187 1.87614 11.0288 1.62537 9.76798C1.37459 8.50716 1.50331 7.20028 1.99525 6.01261C2.48719 4.82494 3.32025 3.80981 4.3891 3.09557C5.45795 2.38134 6.71458 2.00008 8.0001 2C9.28563 2.00008 10.5423 2.38134 11.6111 3.09557C12.68 3.80981 13.513 4.82494 14.005 6.01261C14.4969 7.20028 14.6256 8.50716 14.3748 9.76798C14.1241 11.0288 13.5051 12.187 12.5961 13.096" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M8 8.49994L11.6114 4.88855" stroke="currentColor"></path><path d="M8 9.75C8.69036 9.75 9.25 9.19036 9.25 8.5C9.25 7.80964 8.69036 7.25 8 7.25C7.30964 7.25 6.75 7.80964 6.75 8.5C6.75 9.19036 7.30964 9.75 8 9.75Z" fill="currentColor"></path></svg>` },
  "send-outline": { size: 14, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path d="M6.97211 1.94476C7.55785 1.35914 8.50767 1.35919 9.09343 1.94476L13.921 6.77228L13.2138 7.47939L8.38632 2.65187C8.19108 2.45682 7.87443 2.45677 7.67922 2.65187L2.74397 7.58711L2.03687 6.88L6.97211 1.94476Z" fill="currentColor"></path><path vector-effect="non-scaling-stroke" d="M7.97571 14.5732L8.02421 2.34139" stroke="currentColor"></path></svg>` },
  "queue-outline": { size: 14, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M5 6.75H11" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M5 9H8" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M2.37067 11.2497C1.5872 9.89252 1.32042 8.29798 1.61945 6.7597C1.91847 5.22141 2.76317 3.84293 3.99801 2.87809C5.23285 1.91325 6.7747 1.427 8.33964 1.50888C9.90458 1.59076 11.3873 2.23526 12.5147 3.32369C13.6422 4.41232 14.3384 5.8717 14.4751 7.43304C14.6118 8.99438 14.1797 10.5525 13.2585 11.8205C12.3372 13.0885 10.9889 13.9809 9.4617 14.3334C8.18666 14.6277 6.8587 14.529 5.64964 14.0601C5.17095 13.8745 4.76937 13.4929 4.26509 13.3963C3.67389 13.2832 2.95232 13.5595 2.0377 14.3334" stroke="currentColor"></path></svg>` },
  "checklist-outline": { size: 14, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M3.75 6.25C4.7165 6.25 5.5 5.4665 5.5 4.5C5.5 3.5335 4.7165 2.75 3.75 2.75C2.7835 2.75 2 3.5335 2 4.5C2 5.4665 2.7835 6.25 3.75 6.25Z" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M7.5 4.5H13.5" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M3.75 13.25C4.7165 13.25 5.5 12.4665 5.5 11.5C5.5 10.5335 4.7165 9.75 3.75 9.75C2.7835 9.75 2 10.5335 2 11.5C2 12.4665 2.7835 13.25 3.75 13.25Z" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M7.5 11.5H13.5" stroke="currentColor"></path></svg>` },
  "list-pen-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox=".5 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M4.9375 5.90295H11.0625" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M4.9375 9.02991H8.27841" stroke="currentColor"></path><path d="M12.5 1.32617C13.3039 1.32617 14 1.95171 14 2.77637V7.61328L13 8.68164V2.77637C13 2.55186 12.8007 2.32617 12.5 2.32617H3.5C3.1993 2.32617 3 2.55186 3 2.77637V13.2246C3.00044 13.4489 3.19963 13.6738 3.5 13.6738H8.32812L7.39258 14.6738H3.5C2.69637 14.6738 2.00042 14.0489 2 13.2246V2.77637C2 1.95171 2.69613 1.32617 3.5 1.32617H12.5Z" fill="currentColor"></path><path d="M8.97212 14.3693C9.17511 14.5723 9.37811 14.7753 9.5811 14.9783C9.67012 14.8953 9.75914 14.8123 9.84815 14.7293C11.4505 13.2352 13.0528 11.7411 14.6551 10.247C14.7441 10.164 14.8331 10.081 14.9221 9.99803C14.5989 9.6748 14.2756 9.35157 13.9524 9.02834C13.8694 9.11736 13.7864 9.20637 13.7034 9.29539C12.2093 10.8977 10.7152 12.5 9.22113 14.1023C9.13813 14.1913 9.05513 14.2803 8.97212 14.3693Z" fill="currentColor"></path><path d="M11.6323 13.7841C11.6323 14.0395 11.6323 14.295 11.6323 14.5504C11.6812 14.5523 11.7301 14.5543 11.779 14.5562C12.659 14.5913 13.539 14.6263 14.419 14.6614C14.4679 14.6633 14.5168 14.6653 14.5657 14.6672C14.5657 14.3339 14.5657 14.0006 14.5657 13.6672C14.5168 13.6692 14.4679 13.6711 14.419 13.6731C13.539 13.7081 12.659 13.7432 11.779 13.7783C11.7301 13.7802 11.6812 13.7821 11.6323 13.7841Z" fill="currentColor"></path></svg>` },
  "files-diff-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M4.5 4.5V3C4.5 2.17157 5.17157 1.5 6 1.5H13C13.8284 1.5 14.5 2.17157 14.5 3V10C14.5 10.8284 13.8284 11.5 13 11.5H11.5" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M10 4.5H3C2.17157 4.5 1.5 5.17157 1.5 6V13C1.5 13.8284 2.17157 14.5 3 14.5H10C10.8284 14.5 11.5 13.8284 11.5 13V6C11.5 5.17157 10.8284 4.5 10 4.5Z" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M4.75 8H8.25M6.5 6.25V9.75" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M4.75 12H8.25" stroke="currentColor"></path></svg>` },
  "goal-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M14.5001 8C14.5 9.28552 14.1188 10.5422 13.4045 11.611C12.6903 12.6799 11.6752 13.5129 10.4875 14.0049C9.29982 14.4968 7.99295 14.6255 6.73212 14.3747C5.4713 14.124 4.31314 13.505 3.4041 12.596C2.49514 11.687 1.87614 10.5288 1.62537 9.26798C1.37459 8.00716 1.50331 6.70028 1.99525 5.51261C2.48719 4.32494 3.32025 3.30981 4.3891 2.59557C5.45795 1.88134 6.71458 1.50008 8.0001 1.5" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M11.5 8C11.5001 8.69227 11.2948 9.36901 10.9102 9.94463C10.5257 10.5202 9.97901 10.9689 9.33944 11.2338C8.69986 11.4987 7.99609 11.5681 7.31712 11.433C6.63816 11.2979 6.01449 10.9645 5.52501 10.475C5.03548 9.98552 4.70209 9.36185 4.56702 8.68289C4.43195 8.00392 4.50127 7.30015 4.76619 6.66057C5.03112 6.021 5.47976 5.47436 6.05538 5.08978C6.631 4.70519 7.30774 4.49995 8.00001 4.5" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M8.00024 7.99976L11.2 4.80005" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M12.4719 5.62245C12.4246 5.66972 12.3569 5.69025 12.2913 5.67715L10.7814 5.37555C10.7022 5.35972 10.6402 5.29781 10.6244 5.2186L10.3228 3.70866C10.3097 3.6431 10.3302 3.57533 10.3775 3.52806L12.1826 1.723C12.2863 1.61929 12.4627 1.65879 12.5122 1.79684L12.9271 2.95225C12.9472 3.00847 12.9915 3.05272 13.0477 3.07291L14.2031 3.48774C14.3412 3.5373 14.3807 3.71368 14.277 3.81739L12.4719 5.62245Z" stroke="currentColor"></path></svg>` },
  "sparkle": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M5.875 3C5.875 6.33333 7.54167 8 10.875 8C7.54167 8 5.875 9.66667 5.875 13C5.875 9.66667 4.20833 8 0.875 8C4.20833 8 5.875 6.33333 5.875 3Z" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M12.375 1.55823C12.375 3.39156 13.2917 4.30823 15.125 4.30823C13.2917 4.30823 12.375 5.22489 12.375 7.05823C12.375 5.22489 11.4583 4.30823 9.625 4.30823C11.4583 4.30823 12.375 3.39156 12.375 1.55823Z" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M12.375 10.4418C12.375 11.7751 13.0417 12.4418 14.375 12.4418C13.0417 12.4418 12.375 13.1084 12.375 14.4418C12.375 13.1084 11.7083 12.4418 10.375 12.4418C11.7083 12.4418 12.375 11.7751 12.375 10.4418Z" stroke="currentColor"></path></svg>` },
  "inspect-outline": { size: 12, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M4.67398 4.25061L1.36094 7.86484C1.29085 7.9413 1.29085 8.05866 1.36094 8.13513L4.67398 11.7494" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M11.3262 4.25061L14.6392 7.86484C14.7093 7.9413 14.7093 8.05866 14.6392 8.13513L11.3262 11.7494" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M9.56222 3.62573L6.43774 12.3743" stroke="currentColor"></path></svg>` },
  "skill-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-.25 -.25 17 17" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M4.57788 5.77124H10.7029" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M4.57788 8.89819H7.91879" stroke="currentColor"></path><path d="M12.1404 1.19446C12.9442 1.19446 13.6404 1.81999 13.6404 2.64465V8.89856H12.6404V2.64465C12.6404 2.42015 12.4411 2.19446 12.1404 2.19446H3.14038C2.83968 2.19446 2.64038 2.42015 2.64038 2.64465V13.0929C2.64082 13.3172 2.84001 13.5421 3.14038 13.5421H8.88159V14.5421H3.14038C2.33675 14.5421 1.6408 13.9172 1.64038 13.0929V2.64465C1.64038 1.81999 2.33651 1.19446 3.14038 1.19446H12.1404Z" fill="currentColor"></path><path vector-effect="non-scaling-stroke" d="M12.0051 15.1056C12.0051 13.6395 10.8166 12.451 9.35059 12.451C10.8166 12.451 12.0051 11.2626 12.0051 9.79651C12.0051 11.2626 13.1936 12.451 14.6597 12.451C13.1936 12.451 12.0051 13.6395 12.0051 15.1056Z" stroke="currentColor"></path></svg>` },
  "question-outline": { size: 14, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M8 14.5C11.5899 14.5 14.5 11.5899 14.5 8C14.5 4.41015 11.5899 1.5 8 1.5C4.41015 1.5 1.5 4.41015 1.5 8C1.5 11.5899 4.41015 14.5 8 14.5Z" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M5.75 6.69646C5.75 6.29865 5.88196 5.90976 6.12919 5.57899C6.37643 5.24821 6.72783 4.99041 7.13896 4.83817C7.5501 4.68593 8.0025 4.6461 8.43895 4.72371C8.87541 4.80132 9.27632 4.99289 9.59099 5.27419C9.90566 5.55549 10.12 5.91388 10.2068 6.30406C10.2936 6.69423 10.249 7.09866 10.0787 7.4662C9.90843 7.83373 9.62004 8.14787 9.25003 8.36889C9.19476 8.4019 9.13803 8.43262 9.08004 8.46099C8.52566 8.73217 8 9.20817 8 9.82532" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M8 10.7416V11.7416" stroke="currentColor"></path></svg>` },
  "info-outline": { size: 14, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><circle vector-effect="non-scaling-stroke" cx="8" cy="8" r="6.5" stroke="currentColor"></circle><path vector-effect="non-scaling-stroke" d="M8 7V11M8 4.5V5.5" stroke="currentColor"></path></svg>` },
  "plugin-pinwheel-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M7.84457 5.06199C11.6605 4.93876 14.7962 6.14848 14.8484 7.76397C14.8875 8.97461 13.1838 10.0696 10.7215 10.5942" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M5.12742 8.07731C5.00419 4.26138 6.21391 1.12568 7.8294 1.07351C9.04004 1.03441 10.135 2.73808 10.6596 5.20037" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M8.02457 10.6802C4.20865 10.8034 1.07294 9.5937 1.02077 7.97821C0.981678 6.76758 2.68535 5.67262 5.14763 5.14798" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M10.7476 7.89535C10.8708 11.7113 9.66109 14.847 8.0456 14.8991C6.83496 14.9382 5.74 13.2346 5.21536 10.7723" stroke="currentColor"></path></svg>` },
  "alarm-clock-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M4.09372 11.9895L3.11865 14.0387" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M12.1392 11.9895L13.1143 14.0387" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M8.11646 4.78442V8.03442L10.6165 9.53442" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M8.11646 13.4094C11.154 13.4094 13.6165 10.947 13.6165 7.90942C13.6165 4.87186 11.154 2.40942 8.11646 2.40942C5.07889 2.40942 2.61646 4.87186 2.61646 7.90942C2.61646 10.947 5.07889 13.4094 8.11646 13.4094Z" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M1.75952 4.74323C2.30657 3.65639 3.12646 2.73047 4.12926 2.05542" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M14.3345 4.74323C13.7874 3.65639 12.9675 2.73047 11.9647 2.05542" stroke="currentColor"></path></svg>` },
  "archive-outline": { size: 20, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M13.5 2.5H2.5C1.94772 2.5 1.5 2.94772 1.5 3.5V4.5C1.5 5.05228 1.94772 5.5 2.5 5.5H13.5C14.0523 5.5 14.5 5.05228 14.5 4.5V3.5C14.5 2.94772 14.0523 2.5 13.5 2.5Z" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M2.5 5.5V13.5C2.5 13.7652 2.60536 14.0196 2.79289 14.2071C2.98043 14.3946 3.23478 14.5 3.5 14.5H12.5C12.7652 14.5 13.0196 14.3946 13.2071 14.2071C13.3946 14.0196 13.5 13.7652 13.5 13.5V5.5" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M6.5 9.5H9.5" stroke="currentColor"></path></svg>` },
  "wrap-lines-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M2.3457 3.19299H13.6541" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M2.3457 7.46497H9.19332" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M2.3457 11.7369H6.4849" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M9.1936 7.46497H11.5183C12.6981 7.46497 13.6544 8.42132 13.6544 9.60103C13.6544 10.7808 12.6981 11.7371 11.5183 11.7371H9.1936" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M10.9505 9.7677L9.12262 11.5956C9.04452 11.6737 9.04452 11.8003 9.12262 11.8784L10.9505 13.7063" stroke="currentColor"></path></svg>` },
  "nowrap-fill": { size: 16, svg: () => '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none"><path d="M2 15H1V1H2V15Z" fill="currentColor"></path><path d="M12.3535 7.64645C12.5487 7.84171 12.5487 8.15829 12.3535 8.35355L9.85352 10.8535L9.14648 10.1465L10.793 8.5H3.5V7.5H10.793L9.14648 5.85352L9.85352 5.14648L12.3535 7.64645Z" fill="currentColor"></path><path d="M15 15H14V1H15V15Z" fill="currentColor"></path></svg>' },
  "wrap-fill": { size: 16, svg: () => '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none"><path d="M10.9999 8C10.9999 6.89543 10.1046 6 9 6H4.5V5H9C10.6568 5 11.9999 6.34315 11.9999 8C11.9999 9.65685 10.6568 11 9 11H6.20703L6.85351 11.6465L6.14648 12.3535L4.64652 10.8536C4.45126 10.6583 4.45126 10.3417 4.64652 10.1464L6.14648 8.64648L6.85351 9.35352L6.20703 10H9C10.1046 10 10.9999 9.10457 10.9999 8Z" fill="currentColor"></path><path d="M2 15H1V1H2V15Z" fill="currentColor"></path><path d="M15 15H14V1H15V15Z" fill="currentColor"></path></svg>' },
  "compare-split-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M6 1.5H2.5C1.94772 1.5 1.5 1.94772 1.5 2.5V13.5C1.5 14.0523 1.94772 14.5 2.5 14.5H6C6.55228 14.5 7 14.0523 7 13.5V2.5C7 1.94772 6.55228 1.5 6 1.5Z" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M13.5 1.5H10C9.44772 1.5 9 1.94772 9 2.5V13.5C9 14.0523 9.44772 14.5 10 14.5H13.5C14.0523 14.5 14.5 14.0523 14.5 13.5V2.5C14.5 1.94772 14.0523 1.5 13.5 1.5Z" stroke="currentColor"></path></svg>` },
  "plan-outline": { size: 14, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox=".5 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M4.9375 5.90295H11.0625" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M4.9375 9.02991H8.27841" stroke="currentColor"></path><path d="M12.5 1.32617C13.3039 1.32617 14 1.95171 14 2.77637V7.61328L13 8.68164V2.77637C13 2.55186 12.8007 2.32617 12.5 2.32617H3.5C3.1993 2.32617 3 2.55186 3 2.77637V13.2246C3.00044 13.4489 3.19963 13.6738 3.5 13.6738H8.32812L7.39258 14.6738H3.5C2.69637 14.6738 2.00042 14.0489 2 13.2246V2.77637C2 1.95171 2.69613 1.32617 3.5 1.32617H12.5Z" fill="currentColor"></path><path d="M8.97212 14.3693C9.17511 14.5723 9.37811 14.7753 9.5811 14.9783C9.67012 14.8953 9.75914 14.8123 9.84815 14.7293C11.4505 13.2352 13.0528 11.7411 14.6551 10.247C14.7441 10.164 14.8331 10.081 14.9221 9.99803C14.5989 9.6748 14.2756 9.35157 13.9524 9.02834C13.8694 9.11736 13.7864 9.20637 13.7034 9.29539C12.2093 10.8977 10.7152 12.5 9.22113 14.1023C9.13813 14.1913 9.05513 14.2803 8.97212 14.3693Z" fill="currentColor"></path><path d="M11.6323 13.7841C11.6323 14.0395 11.6323 14.295 11.6323 14.5504C11.6812 14.5523 11.7301 14.5543 11.779 14.5562C12.659 14.5913 13.539 14.6263 14.419 14.6614C14.4679 14.6633 14.5168 14.6653 14.5657 14.6672C14.5657 14.3339 14.5657 14.0006 14.5657 13.6672C14.5168 13.6692 14.4679 13.6711 14.419 13.6731C13.539 13.7081 12.659 13.7432 11.779 13.7783C11.7301 13.7802 11.6812 13.7821 11.6323 13.7841Z" fill="currentColor"></path></svg>` },
  "compact-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" opacity="0.35" d="M8 14.5C11.5899 14.5 14.5 11.5899 14.5 8C14.5 4.41015 11.5899 1.5 8 1.5C4.41015 1.5 1.5 4.41015 1.5 8C1.5 11.5899 4.41015 14.5 8 14.5Z" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M8 1.5C8.85359 1.5 9.69883 1.66813 10.4874 1.99478C11.2761 2.32144 11.9926 2.80022 12.5962 3.40381C13.1998 4.00739 13.6786 4.72394 14.0052 5.51256C14.3319 6.30117 14.5 7.14641 14.5 8" stroke="currentColor"></path></svg>` },
  "shield-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M6.80132 2.14853C7.70663 1.80917 8.70422 1.80919 9.60952 2.14859L14.1296 3.84317V7.11961C14.1296 11.6089 10.7615 13.5975 8.20543 14.5779C5.64931 13.5975 2.28052 11.6089 2.28052 7.11961V3.84317L6.80132 2.14853Z" stroke="currentColor" stroke-linejoin="round"></path></svg>` },
  "check-circle-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><circle vector-effect="non-scaling-stroke" cx="8" cy="8" r="6.5" stroke="currentColor"></circle><path vector-effect="non-scaling-stroke" d="M4.5 8L7 10.5L11.5 6" stroke="currentColor" stroke-linejoin="round"></path></svg>` },
  "unarchive-outline": { size: 20, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="none" stroke-width="${strokeWidth}"><path fill-rule="evenodd" clip-rule="evenodd" d="M15.8659 2.05975C17.2603 2.05995 18.3913 3.19096 18.3914 4.58527V5.4874C18.3914 6.02747 18.2192 6.52672 17.9303 6.93735C17.9336 6.96524 17.9388 6.99318 17.9388 7.02195V12.8884C17.9388 13.6345 17.9395 14.2379 17.8996 14.7254C17.8642 15.1593 17.7936 15.5499 17.6373 15.9141L17.5654 16.0685C17.278 16.6328 16.8405 17.1046 16.3038 17.434L16.0679 17.5661C15.66 17.7739 15.2196 17.8598 14.7237 17.9003C14.2362 17.9401 13.6327 17.9405 12.8867 17.9405H7.11122C6.36511 17.9405 5.76171 17.9401 5.27418 17.9003C4.84051 17.8649 4.44949 17.7952 4.08545 17.6391L3.93104 17.5661C3.36673 17.2785 2.89392 16.8414 2.56465 16.3044L2.43245 16.0685C2.22473 15.6608 2.13878 15.2211 2.09825 14.7254C2.05841 14.2379 2.05912 13.6345 2.05912 12.8884V7.02195C2.05912 6.99284 2.06422 6.96449 2.06758 6.93629C1.77931 6.52592 1.60858 6.02687 1.60858 5.4874V4.58527C1.60876 3.19084 2.73962 2.05975 4.1341 2.05975H15.8659ZM16.4984 7.92936C16.296 7.98169 16.0847 8.01288 15.8659 8.01291H4.1341C3.91478 8.01291 3.70246 7.98194 3.49955 7.92936V12.8884C3.49955 13.6582 3.50053 14.1927 3.53445 14.608C3.56769 15.0146 3.62923 15.244 3.71635 15.415L3.7925 15.5514C3.98339 15.8627 4.25749 16.1165 4.58464 16.2833L4.72529 16.3435C4.88095 16.3993 5.08638 16.4402 5.39158 16.4651C5.80685 16.4991 6.34138 16.5001 7.11122 16.5001H12.8867C13.6564 16.5001 14.1911 16.499 14.6063 16.4651C15.0128 16.432 15.2423 16.3703 15.4133 16.2833L15.5508 16.2061C15.8618 16.0152 16.116 15.7419 16.2827 15.415L16.3429 15.2732C16.3985 15.1177 16.4396 14.9128 16.4645 14.608C16.4985 14.1927 16.4984 13.6583 16.4984 12.8884V7.92936ZM4.1341 3.50019C3.53511 3.50019 3.0492 3.98631 3.04902 4.58527V5.4874C3.04902 6.08649 3.535 6.57248 4.1341 6.57248H15.8659C16.4648 6.57228 16.951 6.08638 16.951 5.4874V4.58527C16.9509 3.98644 16.4647 3.50038 15.8659 3.50019H4.1341Z" fill="currentColor"></path><path vector-effect="non-scaling-stroke" d="M10 14.1V10.1M7.85 12.05L10 9.9L12.15 12.05" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"></path></svg>` },
  "pin-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M9.96976 1.70572L13.1554 3.93629L10.9019 8.12317L11.5158 11.605L10.7192 12.7427L2.52767 7.00693L3.3243 5.86922L6.80612 5.25528L9.96976 1.70572Z" stroke="currentColor" stroke-linejoin="round"></path><path d="M6.05285 9.47511C6.27284 9.16094 6.70586 9.08458 7.02003 9.30457C7.3342 9.52455 7.41055 9.95757 7.19057 10.2717L3.98587 14.4708L3.21223 13.9291L6.05285 9.47511Z" fill="currentColor"></path></svg>` },
  "pin-fill": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M9.96976 1.70572L13.1554 3.93629L10.9019 8.12317L11.5158 11.605L10.7192 12.7427L2.52767 7.00693L3.3243 5.86922L6.80612 5.25528L9.96976 1.70572Z" fill="currentColor" stroke="currentColor" stroke-linejoin="round"></path><path d="M6.05285 9.47511C6.27284 9.16094 6.70586 9.08458 7.02003 9.30457C7.3342 9.52455 7.41055 9.95757 7.19057 10.2717L3.98587 14.4708L3.21223 13.9291L6.05285 9.47511Z" fill="currentColor"></path></svg>` },
  "flat-list-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="${strokeWidth}"><path d="M6 3.5h7.5M6 8h7.5M6 12.5h7.5"></path><path d="M2.6 3.5h.01M2.6 8h.01M2.6 12.5h.01"></path></svg>` },
  "workspace-tree-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="${strokeWidth}"><path d="M14 12.05c0 .8-.65 1.45-1.46 1.45H3.46C2.65 13.5 2 12.85 2 12.05v-8.1c0-.8.65-1.45 1.46-1.45h2.4c.49 0 .94.24 1.21.65l.5.73c.27.4.73.65 1.21.65h3.76c.8 0 1.46.65 1.46 1.45v6.02Z"></path><path d="M8.7 8.1v3M11.2 8.1v3"></path></svg>` },
  "chevrons-up-down-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="${strokeWidth}"><path d="m5.1 6 2.9-2.9L10.9 6"></path><path d="m5.1 10 2.9 2.9 2.9-2.9"></path></svg>` },
  "drag-handle-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="${strokeWidth}"><path d="M4 5h8M4 8h8M4 11h8"></path></svg>` },
  "drag-dots-fill": { size: 14, aspect: [8, 14], svg: () => '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 14" fill="currentColor"><circle cx="2" cy="3" r="1"></circle><circle cx="6" cy="3" r="1"></circle><circle cx="2" cy="7" r="1"></circle><circle cx="6" cy="7" r="1"></circle><circle cx="2" cy="11" r="1"></circle><circle cx="6" cy="11" r="1"></circle></svg>' },
  "archive-off-outline": { size: 16, svg: (strokeWidth) => strokeWidth === ICON_MEDIUM_STROKE ? `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="${strokeWidth}"><mask id="dsw-icon-archive-off-outline-medium-mask" maskUnits="userSpaceOnUse" x="0" y="0" width="16" height="16"><rect x="0" y="0" width="16" height="16" fill="white" stroke="none"></rect><path d="m2.2 1.3 11.6 12.8" stroke="black" stroke-width="4.3"></path></mask><g mask="url(#dsw-icon-archive-off-outline-medium-mask)"><rect x="1.9" y="2.1" width="12.2" height="3.4" rx="1.1"></rect><path d="M2.95 5.7v4.8a2.9 2.9 0 0 0 2.9 2.9h4.3a2.9 2.9 0 0 0 2.9-2.9V5.7"></path></g><path d="m2.2 1.3 11.6 12.8"></path></svg>` : `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="${strokeWidth}"><mask id="dsw-icon-archive-off-outline-regular-mask" maskUnits="userSpaceOnUse" x="0" y="0" width="16" height="16"><rect x="0" y="0" width="16" height="16" fill="white" stroke="none"></rect><path d="m2.2 1.3 11.6 12.8" stroke="black" stroke-width="4"></path></mask><g mask="url(#dsw-icon-archive-off-outline-regular-mask)"><rect x="1.9" y="2.1" width="12.2" height="3.4" rx="1.1"></rect><path d="M2.95 5.7v4.8a2.9 2.9 0 0 0 2.9 2.9h4.3a2.9 2.9 0 0 0 2.9-2.9V5.7"></path></g><path d="m2.2 1.3 11.6 12.8"></path></svg>` },
  "archive-check-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="${strokeWidth}"><rect x="1.9" y="2.1" width="12.2" height="3.4" rx="1.1"></rect><path d="M2.95 5.7v4.8a2.9 2.9 0 0 0 2.9 2.9h4.3a2.9 2.9 0 0 0 2.9-2.9V5.7"></path><path d="m6 9.35 1.4 1.4 2.6-2.6"></path></svg>` },
  "sliders-two-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M1.5 5H8.5M11.5 5H14.5M1.5 11H4.5M7.5 11H14.5" stroke="currentColor"></path><circle vector-effect="non-scaling-stroke" cx="10" cy="5" r="1.5" stroke="currentColor"></circle><circle vector-effect="non-scaling-stroke" cx="6" cy="11" r="1.5" stroke="currentColor"></circle></svg>` },
  "microphone-outline": { size: 16, svg: (strokeWidth) => strokeWidth === ICON_MEDIUM_STROKE ? `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="${strokeWidth}"><rect x="5.15" y="1.65" width="5.7" height="8.7" rx="2.85"></rect><path d="M2.35 8.675C3.075 11.3 5.2 13.125 8 13.125C10.8 13.125 12.925 11.3 13.65 8.675M8 13.125V15"></path></svg>` : `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="${strokeWidth}"><rect x="5" y="1.5" width="6" height="9" rx="3"></rect><path d="M2.35 8.675C3.075 11.3 5.2 13.125 8 13.125C10.8 13.125 12.925 11.3 13.65 8.675M8 13.125V15"></path></svg>` },
  "apps-add-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="${strokeWidth}"><rect x="2.25" y="2.25" width="4" height="4" rx="1"></rect><rect x="2.25" y="9.75" width="4" height="4" rx="1"></rect><rect x="9.75" y="9.75" width="4" height="4" rx="1"></rect><path d="M11.75 1.75v5M9.25 4.25h5"></path></svg>` },
  "apps-add-compact-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="${strokeWidth}"><rect x="2.75" y="2.75" width="4" height="4" rx="1"></rect><rect x="2.75" y="9.25" width="4" height="4" rx="1"></rect><rect x="9.25" y="9.25" width="4" height="4" rx="1"></rect><path d="M11.25 2.25v5M8.75 4.75h5"></path></svg>` },
  "wifi-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="${strokeWidth}"><path d="M1.636 6.236A9 9 0 0 1 14.364 6.236"></path><path d="M3.757 8.357A6 6 0 0 1 12.243 8.357"></path><path d="M5.879 10.479A3 3 0 0 1 10.121 10.479"></path><circle cx="8" cy="12.6" r="0.85" fill="currentColor" stroke="none"></circle></svg>` },
  // The slash knocks a gap out of the arcs, as `archive-off-outline` does.
  "wifi-off-outline": { size: 16, svg: (strokeWidth) => strokeWidth === ICON_MEDIUM_STROKE ? `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="${strokeWidth}"><mask id="dsw-icon-wifi-off-outline-medium-mask" maskUnits="userSpaceOnUse" x="0" y="0" width="16" height="16"><rect x="0" y="0" width="16" height="16" fill="white" stroke="none"></rect><path d="m2.4 2.4 11.2 11.2" stroke="black" stroke-width="4.3"></path></mask><g mask="url(#dsw-icon-wifi-off-outline-medium-mask)"><path d="M1.636 6.236A9 9 0 0 1 14.364 6.236"></path><path d="M3.757 8.357A6 6 0 0 1 12.243 8.357"></path><path d="M5.879 10.479A3 3 0 0 1 10.121 10.479"></path><circle cx="8" cy="12.6" r="0.85" fill="currentColor" stroke="none"></circle></g><path d="m2.4 2.4 11.2 11.2"></path></svg>` : `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="${strokeWidth}"><mask id="dsw-icon-wifi-off-outline-regular-mask" maskUnits="userSpaceOnUse" x="0" y="0" width="16" height="16"><rect x="0" y="0" width="16" height="16" fill="white" stroke="none"></rect><path d="m2.4 2.4 11.2 11.2" stroke="black" stroke-width="4"></path></mask><g mask="url(#dsw-icon-wifi-off-outline-regular-mask)"><path d="M1.636 6.236A9 9 0 0 1 14.364 6.236"></path><path d="M3.757 8.357A6 6 0 0 1 12.243 8.357"></path><path d="M5.879 10.479A3 3 0 0 1 10.121 10.479"></path><circle cx="8" cy="12.6" r="0.85" fill="currentColor" stroke="none"></circle></g><path d="m2.4 2.4 11.2 11.2"></path></svg>` },
  "cursor-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M3.385 3.66A0.6 0.6 0 0 1 4.16 2.885L13.344 6.417A0.5 0.5 0 0 1 13.333 7.354L9.7 8.657A0.9 0.9 0 0 0 9.157 9.2L7.854 12.833A0.5 0.5 0 0 1 6.917 12.844Z" stroke="currentColor"></path></svg>` },
  "keyboard-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M3 3.5H13C13.8284 3.5 14.5 4.17157 14.5 5V11C14.5 11.8284 13.8284 12.5 13 12.5H3C2.17157 12.5 1.5 11.8284 1.5 11V5C1.5 4.17157 2.17157 3.5 3 3.5Z" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M4.25 6.5H4.26M6.75 6.5H6.76M9.25 6.5H9.26M11.75 6.5H11.76" stroke="currentColor" stroke-linecap="round"></path><path vector-effect="non-scaling-stroke" d="M5.5 9.5H10.5" stroke="currentColor" stroke-linecap="round"></path></svg>` },
  "screenshot-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M1.5 5V3.5C1.5 2.39543 2.39543 1.5 3.5 1.5H5" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M11 1.5H12.5C13.6046 1.5 14.5 2.39543 14.5 3.5V5" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M14.5 11V12.5C14.5 13.6046 13.6046 14.5 12.5 14.5H11" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M5 14.5H3.5C2.39543 14.5 1.5 13.6046 1.5 12.5V11" stroke="currentColor"></path><circle vector-effect="non-scaling-stroke" cx="8" cy="8" r="3" stroke="currentColor"></circle></svg>` },
  "window-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}"><path vector-effect="non-scaling-stroke" d="M3 2.5H13C13.8284 2.5 14.5 3.17157 14.5 4V12C14.5 12.8284 13.8284 13.5 13 13.5H3C2.17157 13.5 1.5 12.8284 1.5 12V4C1.5 3.17157 2.17157 2.5 3 2.5Z" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M1.5 6.5H14.5" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M3.5 4.5H6.5" stroke="currentColor"></path></svg>` },
  "terminal-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round"><rect vector-effect="non-scaling-stroke" x="1.5" y="2.5" width="13" height="11" rx="2" stroke="currentColor"></rect><path vector-effect="non-scaling-stroke" d="M4.5 6L6.75 8L4.5 10" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M8 10H11.25" stroke="currentColor"></path></svg>` },
  "agents-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round"><rect vector-effect="non-scaling-stroke" x="2.6" y="3.35" width="7.6" height="5.4" rx="1.8" stroke="currentColor"></rect><path vector-effect="non-scaling-stroke" d="M6.4 3.35V1.85" stroke="currentColor"></path><circle cx="5.05" cy="6.05" r="0.65" fill="currentColor"></circle><circle cx="7.75" cy="6.05" r="0.65" fill="currentColor"></circle><path vector-effect="non-scaling-stroke" d="M2.15 13.85C2.15 11.45 4 10.45 6.4 10.45C8.8 10.45 10.65 11.45 10.65 13.85" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M11.95 4.45H12.15C12.9 4.45 13.4 4.95 13.4 5.7V7.5C13.4 8.25 12.9 8.75 12.15 8.75H11.95" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M11.9 10.95C13.05 11.3 13.8 12.2 13.85 13.85" stroke="currentColor"></path></svg>` },
  "quote-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}" stroke-linecap="round"><path vector-effect="non-scaling-stroke" d="M2.5 5.4C2.5 4.1 3.05 3.25 3.8 2.8" stroke="currentColor"></path><path d="M2 4.9H3.5C3.94183 4.9 4.3 5.25817 4.3 5.7V6.2C4.3 6.64183 3.94183 7 3.5 7H2.5C2.22386 7 2 6.77614 2 6.5V4.9Z" fill="currentColor"></path><path vector-effect="non-scaling-stroke" d="M5.9 5.4C5.9 4.1 6.45 3.25 7.2 2.8" stroke="currentColor"></path><path d="M5.4 4.9H6.9C7.34183 4.9 7.7 5.25817 7.7 5.7V6.2C7.7 6.64183 7.34183 7 6.9 7H5.9C5.62386 7 5.4 6.77614 5.4 6.5V4.9Z" fill="currentColor"></path><path vector-effect="non-scaling-stroke" d="M10.5 3H14" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M10.5 6.5H14" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M2.5 10H14" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M2.5 13.5H14" stroke="currentColor"></path></svg>` },
  "cube-outline": { size: 16, svg: (strokeWidth) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke-width="${strokeWidth}" stroke-linejoin="round"><path vector-effect="non-scaling-stroke" d="M8 1.5L14 4.9V11.1L8 14.5L2 11.1V4.9L8 1.5Z" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M2 4.9L8 8.3L14 4.9" stroke="currentColor"></path><path vector-effect="non-scaling-stroke" d="M8 8.3V14.5" stroke="currentColor"></path></svg>` }
};
var STROKES = { regular: ICON_REGULAR_STROKE, medium: ICON_MEDIUM_STROKE };
function iconSymbolId(glyph, weight) {
  return `dsw-icon-${glyph}-${weight}`;
}
var ICON_SYMBOLS = Object.freeze(Object.fromEntries(
  Object.entries(ICON_ARTWORK).flatMap(([glyph, artwork]) => Object.keys(STROKES).map((weight) => [iconSymbolId(glyph, weight), artwork.svg(STROKES[weight])]))
));

// node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/icons/index.tsx
var import_jsx_runtime3 = __toESM(require_react_jsx_runtime(), 1);
function productIcon(glyph, weight) {
  const { size: defaultSize, aspect: [width, height] = [1, 1] } = ICON_ARTWORK[glyph];
  const id = iconSymbolId(glyph, weight);
  return ({ size = defaultSize, className }) => /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("svg", { width: size * width / height, height: size, className, "data-icon": id, "aria-hidden": "true", children: /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("use", { href: `#${id}` }) });
}
var IconLayersOutlineRegular = productIcon("layers-outline", "regular");
var IconLayersOutlineMedium = productIcon("layers-outline", "medium");
var IconNewChatOutlineRegular = productIcon("new-chat-outline", "regular");
var IconNewChatOutlineMedium = productIcon("new-chat-outline", "medium");
var IconSearchOutlineRegular = productIcon("search-outline", "regular");
var IconSearchOutlineMedium = productIcon("search-outline", "medium");
var IconEyeOutlineRegular = productIcon("eye-outline", "regular");
var IconEyeOutlineMedium = productIcon("eye-outline", "medium");
var IconEyeOffOutlineRegular = productIcon("eye-off-outline", "regular");
var IconEyeOffOutlineMedium = productIcon("eye-off-outline", "medium");
var IconGlobeOutlineRegular = productIcon("globe-outline", "regular");
var IconGlobeOutlineMedium = productIcon("globe-outline", "medium");
var IconSettingsOutlineRegular = productIcon("settings-outline", "regular");
var IconSettingsOutlineMedium = productIcon("settings-outline", "medium");
var IconPanelLeftOutlineRegular = productIcon("panel-left-outline", "regular");
var IconPanelLeftOutlineMedium = productIcon("panel-left-outline", "medium");
var IconEllipsisOutlineRegular = productIcon("ellipsis-outline", "regular");
var IconEllipsisOutlineMedium = productIcon("ellipsis-outline", "medium");
var IconPackageAddOutlineRegular = productIcon("package-add-outline", "regular");
var IconPackageAddOutlineMedium = productIcon("package-add-outline", "medium");
var IconPlusOutlineRegular = productIcon("plus-outline", "regular");
var IconPlusOutlineMedium = productIcon("plus-outline", "medium");
var IconCheckOutlineRegular = productIcon("check-outline", "regular");
var IconCheckOutlineMedium = productIcon("check-outline", "medium");
var IconMailUnreadOutlineRegular = productIcon("mail-unread-outline", "regular");
var IconMailUnreadOutlineMedium = productIcon("mail-unread-outline", "medium");
var IconMailReadOutlineRegular = productIcon("mail-read-outline", "regular");
var IconMailReadOutlineMedium = productIcon("mail-read-outline", "medium");
var IconBranchOutlineRegular = productIcon("branch-outline", "regular");
var IconBranchOutlineMedium = productIcon("branch-outline", "medium");
var IconGitBranchOutlineRegular = productIcon("git-branch-outline", "regular");
var IconGitBranchOutlineMedium = productIcon("git-branch-outline", "medium");
var IconChevronDownOutlineRegular = productIcon("chevron-down-outline", "regular");
var IconChevronDownOutlineMedium = productIcon("chevron-down-outline", "medium");
var IconChevronLeftOutlineRegular = productIcon("chevron-left-outline", "regular");
var IconChevronLeftOutlineMedium = productIcon("chevron-left-outline", "medium");
var IconChevronRightOutlineRegular = productIcon("chevron-right-outline", "regular");
var IconChevronRightOutlineMedium = productIcon("chevron-right-outline", "medium");
var IconTriangleRightFillRegular = productIcon("triangle-right-fill", "regular");
var IconTriangleRightFillMedium = productIcon("triangle-right-fill", "medium");
var IconChevronUpOutlineRegular = productIcon("chevron-up-outline", "regular");
var IconChevronUpOutlineMedium = productIcon("chevron-up-outline", "medium");
var IconCloseOutlineRegular = productIcon("close-outline", "regular");
var IconCloseOutlineMedium = productIcon("close-outline", "medium");
var IconCloseFillRegular = productIcon("close-fill", "regular");
var IconCloseFillMedium = productIcon("close-fill", "medium");
var IconCloseCircleFillRegular = productIcon("close-circle-fill", "regular");
var IconCloseCircleFillMedium = productIcon("close-circle-fill", "medium");
var IconCopyOutlineRegular = productIcon("copy-outline", "regular");
var IconCopyOutlineMedium = productIcon("copy-outline", "medium");
var IconRefreshOutlineRegular = productIcon("refresh-outline", "regular");
var IconRefreshOutlineMedium = productIcon("refresh-outline", "medium");
var IconLikeOutlineRegular = productIcon("like-outline", "regular");
var IconLikeOutlineMedium = productIcon("like-outline", "medium");
var IconLikeFillRegular = productIcon("like-fill", "regular");
var IconLikeFillMedium = productIcon("like-fill", "medium");
var IconDislikeOutlineRegular = productIcon("dislike-outline", "regular");
var IconDislikeOutlineMedium = productIcon("dislike-outline", "medium");
var IconDislikeFillRegular = productIcon("dislike-fill", "regular");
var IconDislikeFillMedium = productIcon("dislike-fill", "medium");
var IconShareOutlineRegular = productIcon("share-outline", "regular");
var IconShareOutlineMedium = productIcon("share-outline", "medium");
var IconDeliverDocRegular = productIcon("deliver-doc", "regular");
var IconDeliverDocMedium = productIcon("deliver-doc", "medium");
var IconEditOutlineRegular = productIcon("edit-outline", "regular");
var IconEditOutlineMedium = productIcon("edit-outline", "medium");
var IconThinkOutlineRegular = productIcon("think-outline", "regular");
var IconThinkOutlineMedium = productIcon("think-outline", "medium");
var IconAgentPresetOutlineRegular = productIcon("agent-preset-outline", "regular");
var IconAgentPresetOutlineMedium = productIcon("agent-preset-outline", "medium");
var IconHubOutlineRegular = productIcon("hub-outline", "regular");
var IconHubOutlineMedium = productIcon("hub-outline", "medium");
var IconBrowseOutlineRegular = productIcon("browse-outline", "regular");
var IconBrowseOutlineMedium = productIcon("browse-outline", "medium");
var IconContextInjectionOutlineRegular = productIcon("context-injection-outline", "regular");
var IconContextInjectionOutlineMedium = productIcon("context-injection-outline", "medium");
var IconLinkOutlineRegular = productIcon("link-outline", "regular");
var IconLinkOutlineMedium = productIcon("link-outline", "medium");
var IconRightUpOutlineRegular = productIcon("right-up-outline", "regular");
var IconRightUpOutlineMedium = productIcon("right-up-outline", "medium");
var IconEnhanceOutlineRegular = productIcon("enhance-outline", "regular");
var IconEnhanceOutlineMedium = productIcon("enhance-outline", "medium");
var IconTrashOutlineRegular = productIcon("trash-outline", "regular");
var IconTrashOutlineMedium = productIcon("trash-outline", "medium");
var IconWarningOutlineRegular = productIcon("warning-outline", "regular");
var IconWarningOutlineMedium = productIcon("warning-outline", "medium");
var IconCheckCircleFillRegular = productIcon("check-circle-fill", "regular");
var IconCheckCircleFillMedium = productIcon("check-circle-fill", "medium");
var IconWarningTriangleOutlineRegular = productIcon("warning-triangle-outline", "regular");
var IconWarningTriangleOutlineMedium = productIcon("warning-triangle-outline", "medium");
var IconUserOutlineRegular = productIcon("user-outline", "regular");
var IconUserOutlineMedium = productIcon("user-outline", "medium");
var IconUsersOutlineRegular = productIcon("users-outline", "regular");
var IconUsersOutlineMedium = productIcon("users-outline", "medium");
var IconPaperPlaneOutlineRegular = productIcon("paper-plane-outline", "regular");
var IconPaperPlaneOutlineMedium = productIcon("paper-plane-outline", "medium");
var IconStopFillRegular = productIcon("stop-fill", "regular");
var IconStopFillMedium = productIcon("stop-fill", "medium");
var IconPaperclipOutlineRegular = productIcon("paperclip-outline", "regular");
var IconPaperclipOutlineMedium = productIcon("paperclip-outline", "medium");
var IconLoadingOutlineRegular = productIcon("loading-outline", "regular");
var IconLoadingOutlineMedium = productIcon("loading-outline", "medium");
var IconDownloadOutlineRegular = productIcon("download-outline", "regular");
var IconDownloadOutlineMedium = productIcon("download-outline", "medium");
var IconUploadOutlineRegular = productIcon("upload-outline", "regular");
var IconUploadOutlineMedium = productIcon("upload-outline", "medium");
var IconArrowBigUpOutlineRegular = productIcon("arrow-big-up-outline", "regular");
var IconArrowBigUpOutlineMedium = productIcon("arrow-big-up-outline", "medium");
var IconEnableFillRegular = productIcon("enable-fill", "regular");
var IconEnableFillMedium = productIcon("enable-fill", "medium");
var IconDisableOutlineRegular = productIcon("disable-outline", "regular");
var IconDisableOutlineMedium = productIcon("disable-outline", "medium");
var IconPlayOutlineRegular = productIcon("play-outline", "regular");
var IconPlayOutlineMedium = productIcon("play-outline", "medium");
var IconPauseOutlineRegular = productIcon("pause-outline", "regular");
var IconPauseOutlineMedium = productIcon("pause-outline", "medium");
var IconSpeakerOutlineRegular = productIcon("speaker-outline", "regular");
var IconSpeakerOutlineMedium = productIcon("speaker-outline", "medium");
var IconFullscreenOutlineRegular = productIcon("fullscreen-outline", "regular");
var IconFullscreenOutlineMedium = productIcon("fullscreen-outline", "medium");
var IconCodeOutlineRegular = productIcon("code-outline", "regular");
var IconCodeOutlineMedium = productIcon("code-outline", "medium");
var IconCordisPluginOutlineRegular = productIcon("cordis-plugin-outline", "regular");
var IconCordisPluginOutlineMedium = productIcon("cordis-plugin-outline", "medium");
var IconApiOutlineRegular = productIcon("api-outline", "regular");
var IconApiOutlineMedium = productIcon("api-outline", "medium");
var IconPersonalizationOutlineRegular = productIcon("personalization-outline", "regular");
var IconPersonalizationOutlineMedium = productIcon("personalization-outline", "medium");
var IconProjectAddOutlineRegular = productIcon("project-add-outline", "regular");
var IconProjectAddOutlineMedium = productIcon("project-add-outline", "medium");
var IconFolderOpenOutlineRegular = productIcon("folder-open-outline", "regular");
var IconFolderOpenOutlineMedium = productIcon("folder-open-outline", "medium");
var IconFolderOpenRegular = productIcon("folder-open", "regular");
var IconFolderOpenMedium = productIcon("folder-open", "medium");
var IconFolderCloseRegular = productIcon("folder-close", "regular");
var IconFolderCloseMedium = productIcon("folder-close", "medium");
var IconTreeCornerRegular = productIcon("tree-corner", "regular");
var IconTreeCornerMedium = productIcon("tree-corner", "medium");
var IconLightOutlineRegular = productIcon("light-outline", "regular");
var IconLightOutlineMedium = productIcon("light-outline", "medium");
var IconDarkOutlineRegular = productIcon("dark-outline", "regular");
var IconDarkOutlineMedium = productIcon("dark-outline", "medium");
var IconFollowsystemOutlineRegular = productIcon("followsystem-outline", "regular");
var IconFollowsystemOutlineMedium = productIcon("followsystem-outline", "medium");
var IconDataOutlineRegular = productIcon("data-outline", "regular");
var IconDataOutlineMedium = productIcon("data-outline", "medium");
var IconDatabaseOutlineRegular = productIcon("database-outline", "regular");
var IconDatabaseOutlineMedium = productIcon("database-outline", "medium");
var IconClockOutlineRegular = productIcon("clock-outline", "regular");
var IconClockOutlineMedium = productIcon("clock-outline", "medium");
var IconGaugeOutlineRegular = productIcon("gauge-outline", "regular");
var IconGaugeOutlineMedium = productIcon("gauge-outline", "medium");
var IconSendOutlineRegular = productIcon("send-outline", "regular");
var IconSendOutlineMedium = productIcon("send-outline", "medium");
var IconQueueOutlineRegular = productIcon("queue-outline", "regular");
var IconQueueOutlineMedium = productIcon("queue-outline", "medium");
var IconChecklistOutlineRegular = productIcon("checklist-outline", "regular");
var IconChecklistOutlineMedium = productIcon("checklist-outline", "medium");
var IconListPenOutlineRegular = productIcon("list-pen-outline", "regular");
var IconListPenOutlineMedium = productIcon("list-pen-outline", "medium");
var IconFilesDiffOutlineRegular = productIcon("files-diff-outline", "regular");
var IconFilesDiffOutlineMedium = productIcon("files-diff-outline", "medium");
var IconGoalOutlineRegular = productIcon("goal-outline", "regular");
var IconGoalOutlineMedium = productIcon("goal-outline", "medium");
var IconSparkleRegular = productIcon("sparkle", "regular");
var IconSparkleMedium = productIcon("sparkle", "medium");
var IconInspectOutlineRegular = productIcon("inspect-outline", "regular");
var IconInspectOutlineMedium = productIcon("inspect-outline", "medium");
var IconSkillOutlineRegular = productIcon("skill-outline", "regular");
var IconSkillOutlineMedium = productIcon("skill-outline", "medium");
var IconQuestionOutlineRegular = productIcon("question-outline", "regular");
var IconQuestionOutlineMedium = productIcon("question-outline", "medium");
var IconInfoOutlineRegular = productIcon("info-outline", "regular");
var IconInfoOutlineMedium = productIcon("info-outline", "medium");
var IconPluginPinwheelOutlineRegular = productIcon("plugin-pinwheel-outline", "regular");
var IconPluginPinwheelOutlineMedium = productIcon("plugin-pinwheel-outline", "medium");
var IconAlarmClockOutlineRegular = productIcon("alarm-clock-outline", "regular");
var IconAlarmClockOutlineMedium = productIcon("alarm-clock-outline", "medium");
var IconArchiveOutlineRegular = productIcon("archive-outline", "regular");
var IconArchiveOutlineMedium = productIcon("archive-outline", "medium");
var IconWrapLinesOutlineRegular = productIcon("wrap-lines-outline", "regular");
var IconWrapLinesOutlineMedium = productIcon("wrap-lines-outline", "medium");
var IconNowrapFillRegular = productIcon("nowrap-fill", "regular");
var IconNowrapFillMedium = productIcon("nowrap-fill", "medium");
var IconWrapFillRegular = productIcon("wrap-fill", "regular");
var IconWrapFillMedium = productIcon("wrap-fill", "medium");
var IconCompareSplitOutlineRegular = productIcon("compare-split-outline", "regular");
var IconCompareSplitOutlineMedium = productIcon("compare-split-outline", "medium");
var IconPlanOutlineRegular = productIcon("plan-outline", "regular");
var IconPlanOutlineMedium = productIcon("plan-outline", "medium");
var IconCompactOutlineRegular = productIcon("compact-outline", "regular");
var IconCompactOutlineMedium = productIcon("compact-outline", "medium");
var IconShieldOutlineRegular = productIcon("shield-outline", "regular");
var IconShieldOutlineMedium = productIcon("shield-outline", "medium");
var IconCheckCircleOutlineRegular = productIcon("check-circle-outline", "regular");
var IconCheckCircleOutlineMedium = productIcon("check-circle-outline", "medium");
var IconUnarchiveOutlineRegular = productIcon("unarchive-outline", "regular");
var IconUnarchiveOutlineMedium = productIcon("unarchive-outline", "medium");
var IconPinOutlineRegular = productIcon("pin-outline", "regular");
var IconPinOutlineMedium = productIcon("pin-outline", "medium");
var IconPinFillRegular = productIcon("pin-fill", "regular");
var IconPinFillMedium = productIcon("pin-fill", "medium");
var IconFlatListOutlineRegular = productIcon("flat-list-outline", "regular");
var IconFlatListOutlineMedium = productIcon("flat-list-outline", "medium");
var IconWorkspaceTreeOutlineRegular = productIcon("workspace-tree-outline", "regular");
var IconWorkspaceTreeOutlineMedium = productIcon("workspace-tree-outline", "medium");
var IconChevronsUpDownOutlineRegular = productIcon("chevrons-up-down-outline", "regular");
var IconChevronsUpDownOutlineMedium = productIcon("chevrons-up-down-outline", "medium");
var IconDragHandleOutlineRegular = productIcon("drag-handle-outline", "regular");
var IconDragHandleOutlineMedium = productIcon("drag-handle-outline", "medium");
var IconDragDotsFillRegular = productIcon("drag-dots-fill", "regular");
var IconDragDotsFillMedium = productIcon("drag-dots-fill", "medium");
var IconArchiveOffOutlineRegular = productIcon("archive-off-outline", "regular");
var IconArchiveOffOutlineMedium = productIcon("archive-off-outline", "medium");
var IconArchiveCheckOutlineRegular = productIcon("archive-check-outline", "regular");
var IconArchiveCheckOutlineMedium = productIcon("archive-check-outline", "medium");
var IconSlidersTwoOutlineRegular = productIcon("sliders-two-outline", "regular");
var IconSlidersTwoOutlineMedium = productIcon("sliders-two-outline", "medium");
var IconMicrophoneOutlineRegular = productIcon("microphone-outline", "regular");
var IconMicrophoneOutlineMedium = productIcon("microphone-outline", "medium");
function appsAddIcon(weight) {
  const Wide = productIcon("apps-add-outline", weight);
  const Compact = productIcon("apps-add-compact-outline", weight);
  return ({ compact = false, ...props }) => compact ? /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(Compact, { ...props }) : /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(Wide, { ...props });
}
var IconAppsAddOutlineRegular = appsAddIcon("regular");
var IconAppsAddOutlineMedium = appsAddIcon("medium");
var IconCursorOutlineRegular = productIcon("cursor-outline", "regular");
var IconCursorOutlineMedium = productIcon("cursor-outline", "medium");
var IconKeyboardOutlineRegular = productIcon("keyboard-outline", "regular");
var IconKeyboardOutlineMedium = productIcon("keyboard-outline", "medium");
var IconScreenshotOutlineRegular = productIcon("screenshot-outline", "regular");
var IconScreenshotOutlineMedium = productIcon("screenshot-outline", "medium");
var IconWindowOutlineRegular = productIcon("window-outline", "regular");
var IconWindowOutlineMedium = productIcon("window-outline", "medium");
var IconTerminalOutlineRegular = productIcon("terminal-outline", "regular");
var IconTerminalOutlineMedium = productIcon("terminal-outline", "medium");
var IconAgentsOutlineRegular = productIcon("agents-outline", "regular");
var IconAgentsOutlineMedium = productIcon("agents-outline", "medium");
var IconQuoteOutlineRegular = productIcon("quote-outline", "regular");
var IconQuoteOutlineMedium = productIcon("quote-outline", "medium");
var IconCubeOutlineRegular = productIcon("cube-outline", "regular");
var IconCubeOutlineMedium = productIcon("cube-outline", "medium");
var IconSaveOutlineRegular = productIcon("save-outline", "regular");
var IconSaveOutlineMedium = productIcon("save-outline", "medium");
var IconWifiOutlineRegular = productIcon("wifi-outline", "regular");
var IconWifiOutlineMedium = productIcon("wifi-outline", "medium");
var IconWifiOffOutlineRegular = productIcon("wifi-off-outline", "regular");
var IconWifiOffOutlineMedium = productIcon("wifi-off-outline", "medium");
var IconRemoteConnectionOutlineRegular = productIcon("remote-connection-outline", "regular");
var IconRemoteConnectionOutlineMedium = productIcon("remote-connection-outline", "medium");

// node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/useModalLayer.ts
var import_react3 = require("react");

// node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/keyboard-composition.ts
function observeComposition(document2) {
  let composing = false;
  let ended = false;
  const start = () => {
    composing = true;
  };
  const end = () => {
    composing = false;
    ended = true;
  };
  const release = () => {
    ended = false;
  };
  const blur = () => {
    composing = false;
    ended = false;
  };
  document2.addEventListener("compositionstart", start, true);
  document2.addEventListener("compositionend", end, true);
  document2.addEventListener("keyup", release, true);
  document2.defaultView?.addEventListener("blur", blur);
  return {
    guards: (event) => {
      const guarded = composing || ended || event.isComposing || event.keyCode === 229;
      ended = false;
      return guarded;
    },
    dispose: () => {
      document2.removeEventListener("compositionstart", start, true);
      document2.removeEventListener("compositionend", end, true);
      document2.removeEventListener("keyup", release, true);
      document2.defaultView?.removeEventListener("blur", blur);
    }
  };
}

// node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/focus.ts
var releases = /* @__PURE__ */ new WeakMap();
var navigationKeys = /* @__PURE__ */ new Set(["Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"]);
function focusWithoutRing(element, options) {
  releases.get(element)?.();
  const release = () => {
    element.removeAttribute("data-dsh-automatic-focus");
    element.removeEventListener("blur", release);
    element.removeEventListener("keydown", navigate, true);
    releases.delete(element);
  };
  const navigate = (event) => {
    if (!event.isComposing && !event.ctrlKey && !event.altKey && !event.metaKey && navigationKeys.has(event.key)) release();
  };
  releases.set(element, release);
  element.setAttribute("data-dsh-automatic-focus", "");
  element.addEventListener("blur", release);
  element.addEventListener("keydown", navigate, true);
  element.focus(options);
  if (!element.matches(":focus")) release();
}

// node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/useModalLayer.ts
var menuPopupSelector = '[data-menu-popup], [role="menu"]';
var modalSelector = `[role="dialog"][aria-modal="true"], ${menuPopupSelector}`;
var layers = /* @__PURE__ */ new WeakMap();
function isBehindModal(anchor) {
  if (anchor === null) return false;
  const top = layers.get(anchor.ownerDocument)?.at(-1);
  return top !== void 0 && !top.element.contains(anchor);
}
var focusable = 'button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), a[href], [tabindex="0"]';
function useModalLayer(dialog, open, onClose) {
  const close = (0, import_react3.useRef)(onClose);
  const pendingRestore = (0, import_react3.useRef)(void 0);
  close.current = onClose;
  (0, import_react3.useLayoutEffect)(() => {
    const target = pendingRestore.current;
    pendingRestore.current = void 0;
    const element = dialog.current;
    if (!open && element?.contains(element.ownerDocument.activeElement) && target?.isConnected && !target.closest("[inert], [hidden]") && !isBehindModal(target)) {
      focusWithoutRing(target, { preventScroll: true });
    }
    if (!open || element === null) return;
    const document2 = element.ownerDocument;
    const composition = observeComposition(document2);
    const previous = document2.activeElement;
    const stack = layers.get(document2) ?? [];
    layers.set(document2, stack);
    const layer = { element, close: () => {
      close.current();
    } };
    stack.push(layer);
    const initial = element.querySelector("[data-modal-autofocus]") ?? element.querySelector(focusable) ?? element;
    if (!element.contains(document2.activeElement)) focusWithoutRing(initial);
    const keydown = (event) => {
      const composing = composition.guards(event);
      if (stack.at(-1) !== layer || event.defaultPrevented || composing || event.ctrlKey || event.altKey || event.metaKey) return;
      if (event.key === "Escape" && !event.shiftKey) {
        event.preventDefault();
        if (!event.repeat) close.current();
      }
      if (event.key !== "Tab") return;
      if (document2.activeElement?.closest(menuPopupSelector)) return;
      const items = [...element.querySelectorAll(focusable)].filter((item) => !item.closest("[inert], [hidden]"));
      const first = items[0] ?? element;
      const last = items.at(-1) ?? element;
      const atEdge = event.shiftKey ? document2.activeElement === first : document2.activeElement === last;
      if (document2.activeElement === element || !element.contains(document2.activeElement) || atEdge) {
        event.preventDefault();
        const target2 = event.shiftKey ? last : first;
        target2.focus();
      }
    };
    document2.addEventListener("keydown", keydown);
    return () => {
      composition.dispose();
      const wasTop = stack.at(-1) === layer;
      stack.splice(stack.indexOf(layer), 1);
      document2.removeEventListener("keydown", keydown);
      if (stack.length === 0) layers.delete(document2);
      if (wasTop) {
        const target2 = previous instanceof HTMLElement && previous.isConnected ? previous : stack.at(-1)?.element;
        if (target2 !== void 0) {
          pendingRestore.current = target2;
          focusWithoutRing(target2);
        }
      }
    };
  }, [dialog, open]);
}

// node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/Modal.module.css
var Modal_default = {
  root: "Modal_root",
  mask: "Modal_mask",
  modalEnter: "Modal_modalEnter",
  dialog: "Modal_dialog",
  content: "Modal_content",
  header: "Modal_header",
  title: "Modal_title",
  warning: "Modal_warning",
  warningIcon: "Modal_warningIcon",
  body: "Modal_body",
  close: "Modal_close",
  description: "Modal_description",
  footer: "Modal_footer"
};

// node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/Modal.tsx
var import_jsx_runtime4 = __toESM(require_react_jsx_runtime(), 1);
function Modal({
  open,
  onClose,
  title,
  closeLabel,
  description,
  children,
  footer,
  className,
  contentClassName,
  onKeyDownCapture,
  headless = false,
  backdropBlur = true,
  shortcutModal,
  tone
}) {
  const dialog = (0, import_react4.useRef)(null);
  useModalLayer(dialog, open, onClose);
  if (!open) return null;
  return (0, import_react_dom.createPortal)(/* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: Modal_default.root, role: "presentation", onKeyDownCapture, children: [
    /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("div", { className: Modal_default.mask, style: backdropBlur ? void 0 : { backdropFilter: "none" }, "aria-hidden": "true", onClick: onClose }),
    /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(
      "div",
      {
        ref: dialog,
        tabIndex: -1,
        "data-shortcut-modal": shortcutModal,
        className: clsx_default(Modal_default.dialog, !headless && tone === "warning" && Modal_default.warning, className),
        role: "dialog",
        "aria-modal": "true",
        "aria-label": title,
        children: headless ? children : /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)(import_jsx_runtime4.Fragment, { children: [
          /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: clsx_default(Modal_default.content, contentClassName), children: [
            /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: Modal_default.header, children: [
              /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("h2", { className: Modal_default.title, children: [
                tone === "warning" && /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(IconWarningOutlineRegular, { size: 18, className: Modal_default.warningIcon, "aria-hidden": "true" }),
                title
              ] }),
              /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("button", { type: "button", className: Modal_default.close, "aria-label": closeLabel, onClick: onClose, children: /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(IconCloseOutlineRegular, { size: 14 }) })
            ] }),
            description !== void 0 && description !== "" && /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("p", { className: Modal_default.description, children: description }),
            children !== void 0 && /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("div", { className: Modal_default.body, children })
          ] }),
          footer !== void 0 && /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("div", { className: Modal_default.footer, children: footer })
        ] })
      }
    )
  ] }), document.body);
}

// node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/Menu.tsx
var import_react12 = require("react");
var import_react_dom5 = require("react-dom");

// node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/useMenuSubmenu.ts
var import_react6 = require("react");

// node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/menu-submenu-position.ts
var SUBMENU_GAP = 4;
var SUBMENU_MARGIN = 12;
function submenuNeedsPage(parent, width, viewportWidth) {
  const right = parent.right + SUBMENU_GAP + width <= viewportWidth - SUBMENU_MARGIN;
  const left = parent.left - SUBMENU_GAP - width >= SUBMENU_MARGIN;
  return !right && !left;
}

// node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/pointer-grace.ts
var import_react5 = require("react");
var POINTER_GRACE_MS = 200;
function usePointerGrace(close) {
  const timerRef = (0, import_react5.useRef)(null);
  const closeRef = (0, import_react5.useRef)(close);
  closeRef.current = close;
  const cancel = (0, import_react5.useCallback)(() => {
    if (timerRef.current === null) return;
    clearTimeout(timerRef.current);
    timerRef.current = null;
  }, []);
  const arm = (0, import_react5.useCallback)(() => {
    cancel();
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      closeRef.current();
    }, POINTER_GRACE_MS);
  }, [cancel]);
  (0, import_react5.useEffect)(() => cancel, [cancel]);
  return { arm, cancel };
}

// node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/useMenuSubmenu.ts
function menuHoverAllowed(event) {
  return event.pointerType !== "touch" && window.matchMedia("(any-hover: hover)").matches;
}
function useMenuSubmenu(options) {
  const { open, items, footer, listRef, searchRowsRef, refocusAnchor } = options;
  const [expanded, setExpanded] = (0, import_react6.useState)(null);
  const panelRef = (0, import_react6.useRef)(null);
  const pendingFocus = (0, import_react6.useRef)(null);
  const entry = [...items, ...footer ?? []].find((item) => !("type" in item) && item.id === expanded?.id && item.disabled !== true && item.submenu !== void 0 && item.submenu.length > 0);
  const trigger = expanded?.trigger ?? null;
  const anchorId = (0, import_react6.useId)().replace(/[^\w-]/g, "");
  const parentAnchor = `--dsh-submenu-parent-${anchorId}`;
  const [needsPage, setNeedsPage] = (0, import_react6.useState)(null);
  const contains = (node) => panelRef.current?.contains(node) === true;
  const invalidated = expanded !== null && entry === void 0;
  const active = document.activeElement;
  const restoreInvalidatedFocus = open && invalidated && (contains(active) || trigger === active);
  const backWasFocused = contains(active) && active?.hasAttribute("data-menu-back") === true;
  const measured = needsPage !== null;
  const page = entry !== void 0 && expanded?.activated === true && needsPage === true;
  const hidden = !measured || needsPage && !page;
  const visible = open && entry !== void 0;
  (0, import_react6.useLayoutEffect)(() => {
    const panel = panelRef.current;
    const parent = listRef.current;
    if (!visible || panel === null || parent === null || trigger === null) {
      setNeedsPage(null);
      return;
    }
    const measureRow = () => {
      panel.style.setProperty("--dsh-submenu-row-offset", `${trigger.getBoundingClientRect().top - parent.getBoundingClientRect().top}px`);
    };
    const measure = () => {
      const layout = panel.getAttribute("data-submenu-layout");
      panel.removeAttribute("data-submenu-layout");
      const width = panel.offsetWidth;
      panel.style.setProperty("--dsh-submenu-height", `${panel.offsetHeight}px`);
      if (layout !== null) panel.setAttribute("data-submenu-layout", layout);
      measureRow();
      const viewport = document.documentElement.clientWidth || window.innerWidth;
      setNeedsPage(submenuNeedsPage(parent.getBoundingClientRect(), width, viewport));
    };
    measure();
    window.addEventListener("resize", measure);
    parent.addEventListener("scroll", measureRow, true);
    const observer = new ResizeObserver(measure);
    for (const element of [parent, trigger, panel]) observer.observe(element);
    return () => {
      window.removeEventListener("resize", measure);
      parent.removeEventListener("scroll", measureRow, true);
      observer.disconnect();
    };
  }, [visible, entry, trigger, listRef]);
  const focusFirstChild = () => {
    const panel = panelRef.current;
    const first = panel?.querySelector('button[role="menuitem"]:not(:disabled):not([data-menu-back])') ?? panel?.querySelector("button:not(:disabled)");
    first?.focus();
  };
  const returnToParent = () => {
    cancelClose();
    pendingFocus.current = trigger;
    setExpanded(null);
  };
  const collapse = () => {
    cancelClose();
    if (contains(document.activeElement)) returnToParent();
    else setExpanded(null);
  };
  const { arm: armClose, cancel: cancelClose } = usePointerGrace(() => {
    if (!page) collapse();
  });
  const openChild = (id, target, enter = false) => {
    cancelClose();
    if (trigger !== target && contains(document.activeElement)) {
      pendingFocus.current = target;
      target.focus();
      pendingFocus.current = null;
    }
    pendingFocus.current = enter ? "child" : null;
    setExpanded((current) => current?.id === id ? enter && !current.activated ? { ...current, activated: true } : current : { id, trigger: target, activated: enter });
    if (enter) focusFirstChild();
  };
  (0, import_react6.useLayoutEffect)(() => {
    if (!open || invalidated) {
      cancelClose();
      pendingFocus.current = null;
      setExpanded(null);
      if (restoreInvalidatedFocus && (document.activeElement === document.body || document.activeElement === trigger)) {
        const target = trigger?.isConnected === true && !trigger.disabled ? trigger : listRef.current?.querySelector("button:not(:disabled)");
        pendingFocus.current = target ?? null;
        if (target != null) target.focus();
        else refocusAnchor();
        pendingFocus.current = null;
      }
      return;
    }
    if (entry === void 0 && pendingFocus.current instanceof HTMLButtonElement) {
      pendingFocus.current.focus();
      pendingFocus.current = null;
    }
    if (entry === void 0 || hidden) return;
    if (pendingFocus.current === "child" || page && listRef.current?.contains(document.activeElement) || !page && backWasFocused) {
      focusFirstChild();
      pendingFocus.current = null;
    }
  }, [open, entry, needsPage, page, hidden, invalidated, restoreInvalidatedFocus, backWasFocused, cancelClose]);
  const collapseFrom = (event) => {
    const row = event.target.closest('button[role="menuitem"]');
    if (row === null || row.getAttribute("aria-haspopup") === "menu") return;
    const rootRows = searchRowsRef.current ?? listRef.current;
    if (rootRows !== null && row.closest(menuPopupSelector) === rootRows) collapse();
  };
  return {
    entry,
    panelRef,
    parentAnchor,
    measured,
    page,
    hidden,
    contains,
    activeList: (focused) => page || contains(focused) ? panelRef.current : searchRowsRef.current ?? listRef.current,
    returnToParent: () => {
      if (entry === void 0 || hidden) return false;
      returnToParent();
      return true;
    },
    openChild,
    focusParent: (id, target) => {
      if (pendingFocus.current !== target) openChild(id, target);
    },
    leave: () => {
      if (!page) armClose();
    },
    cancelClose,
    collapseFrom
  };
}

// node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/MenuRow.tsx
var import_react9 = require("react");

// node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/ShortcutKeys.module.css
var ShortcutKeys_default = {
  keys: "ShortcutKeys_keys",
  key: "ShortcutKeys_key",
  tooltip: "ShortcutKeys_tooltip",
  separator: "ShortcutKeys_separator",
  joined: "ShortcutKeys_joined"
};

// node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/ShortcutKeys.tsx
var import_jsx_runtime5 = __toESM(require_react_jsx_runtime(), 1);
function ShortcutKeys({ keys, variant = "plain", className }) {
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: clsx_default(ShortcutKeys_default.keys, variant === "tooltip" && ShortcutKeys_default.tooltip, variant === "tooltip" && keys.includes("+") && ShortcutKeys_default.joined, className), children: keys.map((key, index) => /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("kbd", { className: key === "+" ? ShortcutKeys_default.separator : ShortcutKeys_default.key, children: key }, index)) });
}

// node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/Tooltip.tsx
var import_react8 = require("react");
var import_react_dom2 = require("react-dom");

// node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/tooltip-placement.ts
var opposite = { right: "left", left: "right", top: "bottom", bottom: "top" };
function placeTooltip(input) {
  const { anchor, viewportWidth, viewportHeight, side, align, gap } = input;
  let { width, height } = input;
  const margin = 12;
  const maxWidth = Math.max(0, viewportWidth - margin * 2);
  const maxHeight = Math.max(0, viewportHeight - margin * 2);
  width = Math.min(width, maxWidth);
  height = Math.min(height, maxHeight);
  const clampX = (x) => Math.max(margin, Math.min(x, viewportWidth - margin - width));
  const clampY = (y) => Math.max(margin, Math.min(y, viewportHeight - margin - height));
  const horizontal = side === "right" || side === "left";
  const candidates = [side, opposite[side], ...horizontal ? ["bottom", "top"] : ["right", "left"]];
  const positions = {
    right: { left: anchor.right + 10, top: clampY((anchor.top + anchor.bottom - height) / 2) },
    left: { left: anchor.left - 10 - width, top: clampY((anchor.top + anchor.bottom - height) / 2) },
    bottom: { left: clampX(align === "end" ? anchor.right - width : (anchor.left + anchor.right - width) / 2), top: anchor.bottom + gap },
    top: { left: clampX(align === "end" ? anchor.right - width : (anchor.left + anchor.right - width) / 2), top: anchor.top - gap - height }
  };
  for (const candidate of candidates) {
    const position2 = positions[candidate];
    if (position2.left >= margin && position2.top >= margin && position2.left + width <= viewportWidth - margin && position2.top + height <= viewportHeight - margin) {
      return { ...position2, side: candidate, width, height, overflow: false };
    }
  }
  const position = positions[side];
  return { left: clampX(position.left), top: clampY(position.top), side, width, height, overflow: true };
}

// node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/useDismissOnOutsidePointer.ts
var import_react7 = require("react");
function useDismissOnOutsidePointer(root, open, setOpen, portal) {
  (0, import_react7.useEffect)(() => {
    if (!open) return;
    const closeOutside = (event) => {
      if (event.target instanceof Node && root.current?.contains(event.target) !== true && portal?.current?.contains(event.target) !== true) {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
    };
  }, [root, open, setOpen, portal]);
}

// node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/Tooltip.module.css
var Tooltip_default = {
  bubble: "Tooltip_bubble",
  "tooltip-in": "Tooltip_tooltip-in",
  label: "Tooltip_label"
};

// node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/input-modality.ts
var INPUT_MODALITY = { pointer: "pointer", keyboard: "keyboard" };
var INPUT_MODALITY_ATTRIBUTE = "data-input-modality";
var FOCUS_NAVIGATION = /* @__PURE__ */ new Set(["Tab", "Home", "End", "PageUp", "PageDown"]);
var pointerType = null;
var pointerOwnsFocus = false;
var keyFocusOrigin;
function publish() {
  document.documentElement.setAttribute(INPUT_MODALITY_ATTRIBUTE, pointerOwnsFocus ? INPUT_MODALITY.pointer : INPUT_MODALITY.keyboard);
}
function pointerModality() {
  return pointerType !== null;
}
function touchModality() {
  return pointerType === "touch";
}
if (typeof window !== "undefined") {
  window.addEventListener("pointerdown", (event) => {
    pointerType = event.pointerType;
    pointerOwnsFocus = true;
    keyFocusOrigin = void 0;
    publish();
  }, true);
  window.addEventListener("keydown", (event) => {
    pointerType = null;
    if (event.isComposing) {
      keyFocusOrigin = void 0;
      return;
    }
    keyFocusOrigin = event.composedPath()[0];
    if (!FOCUS_NAVIGATION.has(event.key) && !event.key.startsWith("Arrow")) return;
    pointerOwnsFocus = false;
    publish();
  }, true);
  window.addEventListener("focusin", (event) => {
    if (keyFocusOrigin === void 0 || event.composedPath()[0] === keyFocusOrigin) return;
    keyFocusOrigin = void 0;
    if (!pointerOwnsFocus) return;
    pointerOwnsFocus = false;
    publish();
  }, true);
  window.addEventListener("blur", () => {
    keyFocusOrigin = void 0;
  });
}

// node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/Tooltip.tsx
var import_jsx_runtime6 = __toESM(require_react_jsx_runtime(), 1);
var TooltipSuppression = (0, import_react8.createContext)(null);
var REF_IN_PROPS = Number.parseInt(import_react8.version, 10) >= 19;
function anchorRef(anchor) {
  if (!REF_IN_PROPS) return anchor.ref;
  return anchor.props.ref;
}
function clipped(anchor) {
  return [anchor, ...anchor.querySelectorAll("*")].some((el) => el instanceof HTMLElement && el.scrollWidth > el.clientWidth);
}
function Tooltip({ label, shortcutKeys, side = "right", align = "center", delayMs = 0, focusDelayMs = 0, gap = 8, disabled = false, portal = false, maxWidth, openOnClick = false, onlyWhenClipped = false, children }) {
  const id = (0, import_react8.useId)();
  const [pinned, setPinned] = (0, import_react8.useState)(false);
  const anchor = (0, import_react8.useRef)(null);
  const childRef = anchorRef(children);
  const mergedRef = (0, import_react8.useCallback)((el) => {
    anchor.current = el;
    if (typeof childRef === "function") childRef(el);
    else if (childRef != null) childRef.current = el;
  }, [childRef]);
  const [pos, setPos] = (0, import_react8.useState)(null);
  const bubble = (0, import_react8.useRef)(null);
  const resolvedLabel = pos === null ? null : typeof label === "function" ? label() : label;
  const showTimer = (0, import_react8.useRef)(null);
  const triggers = (0, import_react8.useRef)({ hover: false, focus: false });
  const suppressAncestors = (0, import_react8.useContext)(TooltipSuppression);
  const [suppressed, setSuppressed] = (0, import_react8.useState)(false);
  const announce = (0, import_react8.useCallback)((active) => {
    suppressAncestors?.(active);
  }, [suppressAncestors]);
  const visible = pos !== null && !disabled;
  (0, import_react8.useEffect)(() => {
    const el = bubble.current;
    if (pos === null || !visible || suppressed || el === null) return;
    let size;
    let anchorRect = pos;
    const fit = () => {
      if (size === void 0) return;
      const placement = placeTooltip({
        anchor: anchorRect,
        width: size.inlineSize,
        height: size.blockSize,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        side,
        align,
        gap
      });
      const horizontal = placement.side === "right" || placement.side === "left";
      const offsetX = horizontal ? 0 : align === "end" ? placement.width : placement.width / 2;
      const offsetY = horizontal ? placement.height / 2 : placement.side === "top" ? placement.height : 0;
      el.style.left = `${placement.left + offsetX}px`;
      el.style.top = `${placement.top + offsetY}px`;
      el.dataset.side = placement.side;
      el.style.visibility = "visible";
    };
    const onResize = () => {
      if (anchor.current !== null) anchorRect = anchor.current.getBoundingClientRect();
      fit();
    };
    const observer = new ResizeObserver((entries) => {
      size = entries[0]?.borderBoxSize[0];
      fit();
    });
    observer.observe(el, { box: "border-box" });
    window.addEventListener("resize", onResize);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", onResize);
    };
  }, [align, gap, pos, side, suppressed, visible]);
  (0, import_react8.useEffect)(() => {
    announce(visible);
    return () => {
      announce(false);
    };
  }, [announce, visible]);
  const cancelShow = (0, import_react8.useCallback)(() => {
    if (showTimer.current === null) return;
    clearTimeout(showTimer.current);
    showTimer.current = null;
  }, []);
  (0, import_react8.useEffect)(() => {
    if (pinned && (disabled || !openOnClick)) setPinned(false);
    if (disabled) {
      cancelShow();
      triggers.current = { hover: false, focus: false };
      setPos(null);
    }
    return cancelShow;
  }, [cancelShow, disabled, openOnClick, pinned]);
  const show = () => {
    if (disabled) return;
    const el = anchor.current;
    if (el === null) return;
    if (onlyWhenClipped && !clipped(el)) return;
    setPos(el.getBoundingClientRect());
    announce(true);
  };
  const showAfterDelay = (delay) => {
    cancelShow();
    if (delay <= 0) {
      show();
      return;
    }
    showTimer.current = setTimeout(() => {
      showTimer.current = null;
      show();
    }, delay);
  };
  const withdraw = (0, import_react8.useCallback)(() => {
    setPinned(false);
    setPos(null);
    announce(false);
  }, [announce]);
  const hide = () => {
    cancelShow();
    if (!triggers.current.hover && !triggers.current.focus && !pinned) withdraw();
  };
  const dismiss = (0, import_react8.useCallback)(() => {
    cancelShow();
    triggers.current = { hover: false, focus: false };
    withdraw();
  }, [cancelShow, withdraw]);
  useDismissOnOutsidePointer(anchor, openOnClick && visible, dismiss, bubble);
  (0, import_react8.useEffect)(() => {
    if (!openOnClick || !visible) return;
    const onKeyDown = (event) => {
      if (event.key !== "Escape" && event.key !== "Tab") return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
      }
      dismiss();
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [dismiss, openOnClick, visible]);
  const content = visible && !suppressed && /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)(
    "span",
    {
      ref: bubble,
      id: openOnClick ? id : void 0,
      className: Tooltip_default.bubble,
      "data-side": side,
      "data-portal": portal || void 0,
      "data-pinned": pinned || void 0,
      "data-align": align,
      "data-has-shortcut": shortcutKeys?.length ? true : void 0,
      style: { left: pos.left, top: pos.top, visibility: "hidden", ...maxWidth === void 0 ? {} : { maxWidth: `min(${maxWidth}px, calc(100vw - 24px))` } },
      role: "tooltip",
      "aria-label": shortcutKeys?.length ? [resolvedLabel, shortcutKeys.join(" ")].filter(Boolean).join(" ") : void 0,
      children: [
        resolvedLabel && /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { className: Tooltip_default.label, children: resolvedLabel }),
        shortcutKeys !== void 0 && shortcutKeys.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(ShortcutKeys, { keys: shortcutKeys, variant: "tooltip" })
      ]
    }
  );
  return /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)(TooltipSuppression.Provider, { value: setSuppressed, children: [
    (0, import_react8.cloneElement)(children, {
      ref: mergedRef,
      "aria-describedby": openOnClick && visible ? [children.props["aria-describedby"], id].filter(Boolean).join(" ") : children.props["aria-describedby"],
      onPointerEnter: (e) => {
        children.props.onPointerEnter?.(e);
        if (e.pointerType === "touch") return;
        if (e.pointerType === "mouse" && !window.matchMedia("(any-hover: hover)").matches) return;
        triggers.current.hover = true;
        showAfterDelay(delayMs);
      },
      onPointerLeave: (e) => {
        children.props.onPointerLeave?.(e);
        triggers.current.hover = false;
        cancelShow();
        if (!pinned) withdraw();
      },
      onPointerDown: (e) => {
        children.props.onPointerDown?.(e);
        if (e.pointerType === "touch" && !pinned) dismiss();
      },
      // Activating an ordinary action dismisses the bubble: it often changes
      // what the anchor now does (pin → unpin), and the click leaves the
      // anchor focused, which would otherwise pin the relabelled bubble up.
      onClick: (e) => {
        children.props.onClick?.(e);
        triggers.current.focus = false;
        cancelShow();
        if (openOnClick && !disabled && !pinned) {
          setPinned(true);
          show();
        } else withdraw();
      },
      onFocus: (e) => {
        children.props.onFocus?.(e);
        if (pointerModality()) return;
        triggers.current.focus = true;
        showAfterDelay(focusDelayMs);
      },
      onBlur: (e) => {
        children.props.onBlur?.(e);
        triggers.current.focus = false;
        hide();
      }
    }),
    portal ? content !== false && (0, import_react_dom2.createPortal)(content, document.body) : content
  ] });
}

// node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/Menu.module.css
var Menu_default = {
  root: "Menu_root",
  list: "Menu_list",
  submenu: "Menu_submenu",
  portal: "Menu_portal",
  sideTop: "Menu_sideTop",
  alignEnd: "Menu_alignEnd",
  scrollable: "Menu_scrollable",
  viewport: "Menu_viewport",
  footer: "Menu_footer",
  separator: "Menu_separator",
  searchRows: "Menu_searchRows",
  search: "Menu_search",
  searchStatus: "Menu_searchStatus",
  itemWrap: "Menu_itemWrap",
  item: "Menu_item",
  denseList: "Menu_denseList",
  label: "Menu_label",
  compactList: "Menu_compactList",
  itemIcon: "Menu_itemIcon",
  check: "Menu_check",
  itemLabel: "Menu_itemLabel",
  shortcut: "Menu_shortcut",
  shortcutKeys: "Menu_shortcutKeys",
  selected: "Menu_selected",
  selectedFill: "Menu_selectedFill",
  danger: "Menu_danger",
  submenuAnchor: "Menu_submenuAnchor",
  parentPage: "Menu_parentPage"
};

// node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/MenuRow.tsx
var import_jsx_runtime7 = __toESM(require_react_jsx_runtime(), 1);
function MenuRow({
  children,
  icon,
  shortcut,
  current,
  disabled = false,
  disabledReason,
  danger,
  separatorBefore,
  selected,
  selection = "check",
  reserveIcon,
  decorativeIcon = true,
  wrapperProps,
  ...button
}) {
  const reasonId = (0, import_react9.useId)();
  const explained = disabled && disabledReason !== void 0;
  return /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { ...wrapperProps, className: Menu_default.itemWrap, children: [
    separatorBefore && /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { className: Menu_default.separator, role: "separator" }),
    /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(Tooltip, { label: disabledReason ?? "", disabled: !explained, side: "bottom", delayMs: 500, maxWidth: 300, portal: true, children: /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)(
      "button",
      {
        ...button,
        type: "button",
        role: "menuitem",
        className: clsx_default(Menu_default.item, selected && (selection === "fill" ? Menu_default.selectedFill : Menu_default.selected), danger && Menu_default.danger),
        disabled: disabled && !explained,
        "aria-disabled": explained || void 0,
        "aria-describedby": explained ? reasonId : void 0,
        "aria-keyshortcuts": shortcut?.aria,
        "aria-current": current === true ? "page" : void 0,
        onClick: explained ? void 0 : button.onClick,
        children: [
          (icon !== void 0 || reserveIcon) && /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { "aria-hidden": decorativeIcon || void 0, className: Menu_default.itemIcon, children: icon }),
          /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { className: Menu_default.itemLabel, children }),
          shortcut !== void 0 && /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { "aria-hidden": "true", className: Menu_default.shortcut, children: /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(ShortcutKeys, { keys: shortcut.keys, className: Menu_default.shortcutKeys }) }),
          selected && selection === "check" && /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(IconCheckOutlineRegular, { className: Menu_default.check }),
          button["aria-haspopup"] === "menu" && /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(IconChevronRightOutlineRegular, { "aria-hidden": "true", className: Menu_default.check })
        ]
      }
    ) }),
    explained && /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { id: reasonId, hidden: true, children: disabledReason })
  ] });
}
function menuIconColumns(entries, contextual) {
  const aligned = /* @__PURE__ */ new Set();
  if (!contextual) return aligned;
  let group = [];
  const finish = () => {
    if (group.some((entry) => !("type" in entry) && entry.icon !== void 0)) {
      for (const entry of group) aligned.add(entry);
    }
    group = [];
  };
  for (const entry of entries) {
    if ("type" in entry && entry.type === "separator") finish();
    else group.push(entry);
  }
  finish();
  return aligned;
}
function renderMenuDecoration(entry) {
  return entry.type === "separator" ? /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { className: Menu_default.separator, role: "separator" }, entry.id) : /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { className: Menu_default.label, role: "presentation", children: entry.text }, entry.id);
}

// node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/SubmenuPanel.tsx
var import_react11 = require("react");
var import_react_dom4 = require("react-dom");

// node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/MenuSurface.tsx
var import_react10 = require("react");
var import_react_dom3 = require("react-dom");

// node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/MenuSurface.module.css
var MenuSurface_default = {
  surface: "MenuSurface_surface",
  backing: "MenuSurface_backing",
  compact: "MenuSurface_compact",
  material: "MenuSurface_material",
  "dsh-context-menu-in": "MenuSurface_dsh-context-menu-in",
  "dsh-context-menu-out": "MenuSurface_dsh-context-menu-out"
};

// node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/MenuSurface.tsx
var import_jsx_runtime8 = __toESM(require_react_jsx_runtime(), 1);
var MENU_TRANSITION_MS = Object.freeze({ enter: 40, dismiss: 80, replace: 10, prepare: 20 });
var MenuSurface = (0, import_react10.forwardRef)(function MenuSurface2({
  compact = false,
  phase,
  className,
  style,
  children,
  ...props
}, ref) {
  const id = (0, import_react10.useId)();
  const backingRef = (0, import_react10.useRef)(null);
  (0, import_react10.useLayoutEffect)(() => {
    document.body.appendChild(backingRef.current);
  }, []);
  const anchorStyle = {
    "--dsh-menu-anchor": `--dsh-menu-${id.replace(/[^\w-]/g, "")}`,
    "--dsh-menu-enter": `${MENU_TRANSITION_MS.enter}ms`,
    "--dsh-menu-dismiss": `${MENU_TRANSITION_MS.dismiss}ms`,
    "--dsh-menu-replace": `${MENU_TRANSITION_MS.replace}ms`
  };
  return /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)(import_jsx_runtime8.Fragment, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)(
      "div",
      {
        ...props,
        ref,
        "data-menu-material": "translucent",
        "data-menu-phase": phase,
        className: clsx_default(MenuSurface_default.surface, compact && MenuSurface_default.compact, className),
        style: { ...style, ...anchorStyle },
        children: [
          /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { "aria-hidden": "true", className: MenuSurface_default.material }),
          children
        ]
      }
    ),
    (0, import_react_dom3.createPortal)(
      /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
        "div",
        {
          ref: backingRef,
          "aria-hidden": "true",
          "data-menu-backing": "",
          "data-menu-phase": phase,
          className: clsx_default(MenuSurface_default.backing, compact && MenuSurface_default.compact),
          style: { ...anchorStyle, visibility: style?.visibility }
        }
      ),
      document.body
    )
  ] });
});

// node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/SubmenuPanel.tsx
var import_jsx_runtime9 = __toESM(require_react_jsx_runtime(), 1);
function anchors(submenu, hidden) {
  return { "--dsh-submenu-parent": submenu.parentAnchor, ...hidden ? { visibility: "hidden" } : {} };
}
function SubmenuEntryRow({ item, reserveIcon, onSelect }) {
  const select = (0, import_react11.useCallback)(() => {
    onSelect?.(item.id);
  }, [item.id, onSelect]);
  return /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(
    MenuRow,
    {
      icon: item.icon,
      reserveIcon,
      disabled: item.disabled,
      danger: item.danger,
      shortcut: item.shortcut,
      onClick: select,
      children: item.label
    }
  );
}
function SubmenuPanel({ entry, submenu, compact, dense, contextual, backLabel, onSelect, onClose, afterSelection }) {
  const columns = menuIconColumns(entry.submenu, contextual);
  const onPanelPointerLeave = (0, import_react11.useCallback)((event) => {
    if (menuHoverAllowed(event)) submenu.leave();
  }, [submenu]);
  const onPanelContextMenu = (0, import_react11.useCallback)((event) => {
    event.preventDefault();
    event.stopPropagation();
    onClose();
  }, [onClose]);
  const onPanelClick = (0, import_react11.useCallback)((event) => {
    event.stopPropagation();
    afterSelection();
  }, [afterSelection]);
  return (0, import_react_dom4.createPortal)(/* @__PURE__ */ (0, import_jsx_runtime9.jsxs)(
    MenuSurface,
    {
      ref: submenu.panelRef,
      compact,
      className: clsx_default(Menu_default.submenu, Menu_default.scrollable, dense && Menu_default.denseList, compact && Menu_default.compactList),
      style: anchors(submenu, submenu.hidden),
      "data-submenu-layout": submenu.measured ? submenu.page ? "page" : "side" : void 0,
      "data-contextual": contextual ? "" : void 0,
      role: "menu",
      onPointerEnter: submenu.cancelClose,
      onPointerLeave: onPanelPointerLeave,
      onContextMenu: contextual ? onPanelContextMenu : void 0,
      onClick: onPanelClick,
      children: [
        submenu.page && /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)(import_jsx_runtime9.Fragment, { children: [
          /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(
            MenuRow,
            {
              "data-menu-back": "",
              icon: /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(IconChevronLeftOutlineRegular, { className: Menu_default.check }),
              onClick: submenu.returnToParent,
              children: backLabel
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("div", { className: Menu_default.separator, role: "separator" })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("div", { className: Menu_default.viewport, role: "presentation", children: entry.submenu.map((sub) => "type" in sub ? renderMenuDecoration(sub) : /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(SubmenuEntryRow, { item: sub, reserveIcon: columns.has(sub), onSelect }, sub.id)) })
      ]
    }
  ), document.body);
}

// node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/SearchField.module.css
var SearchField_default = {
  field: "SearchField_field",
  leading: "SearchField_leading",
  clear: "SearchField_clear",
  input: "SearchField_input"
};

// node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/SearchField.tsx
var import_jsx_runtime10 = __toESM(require_react_jsx_runtime(), 1);
function SearchField({ inputRef, rootRef, className, placeholder, value, onChange, clearLabel, onClear, ...input }) {
  return /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { ref: rootRef, "data-search-field": "", className: clsx_default(SearchField_default.field, className), children: [
    /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("span", { className: SearchField_default.leading, "aria-hidden": "true", children: /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(IconSearchOutlineRegular, { size: 14 }) }),
    /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(
      "input",
      {
        ...input,
        ref: inputRef,
        className: SearchField_default.input,
        type: "text",
        placeholder,
        value,
        onChange: (event) => {
          onChange(event.currentTarget.value);
        }
      }
    ),
    clearLabel !== void 0 && /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("button", { type: "button", className: SearchField_default.clear, "aria-label": clearLabel, onClick: (event) => {
      event.stopPropagation();
      onClear();
    }, children: /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(IconCloseFillRegular, {}) })
  ] });
}

// node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/Menu.tsx
var import_jsx_runtime11 = __toESM(require_react_jsx_runtime(), 1);
function menuButtons(container) {
  return Array.from(container?.querySelectorAll("button:not(:disabled)") ?? []);
}
function MenuEntryRow({ entry, reserveIcon, selected, selection, submenu, onSelect }) {
  const hasSub = entry.submenu !== void 0 && entry.submenu.length > 0;
  const enter = (0, import_react12.useCallback)((event) => {
    if (!menuHoverAllowed(event) || entry.disabled) return;
    const trigger = event.currentTarget.querySelector("button");
    if (trigger !== null) submenu.openChild(entry.id, trigger);
  }, [entry.disabled, entry.id, submenu]);
  const leave = (0, import_react12.useCallback)((event) => {
    if (menuHoverAllowed(event)) submenu.leave();
  }, [submenu]);
  const focus = (0, import_react12.useCallback)((event) => {
    submenu.focusParent(entry.id, event.currentTarget);
  }, [entry.id, submenu]);
  const activate = (0, import_react12.useCallback)((event) => {
    if (hasSub) submenu.openChild(entry.id, event.currentTarget, true);
    else onSelect?.(entry.id);
  }, [entry.id, hasSub, onSelect, submenu]);
  return /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
    MenuRow,
    {
      icon: entry.icon,
      reserveIcon,
      disabled: entry.disabled,
      danger: entry.danger,
      shortcut: entry.shortcut,
      selected,
      selection,
      "aria-haspopup": hasSub ? "menu" : void 0,
      "aria-expanded": hasSub ? submenu.entry?.id === entry.id && !submenu.hidden : void 0,
      wrapperProps: hasSub ? { onPointerEnter: enter, onPointerLeave: leave } : void 0,
      onFocus: hasSub ? focus : void 0,
      onClick: activate,
      children: entry.label
    }
  );
}
function Menu({ open, anchor, items = [], children, submenuBackLabel, selectedId, selectedIds, onSelect, onClose, align = "start", side = "bottom", portal = false, closeOnPointerLeave = false, dense = false, compact = false, autoFocus = false, selection = "check", anchorRef: anchorRef2, anchorPoint, minWidthFromAnchor = false, footer, search, maxVisibleRows, className, listClassName, contextual = false, exiting, returnFocus, isExternalTrigger }) {
  const rootRef = (0, import_react12.useRef)(null);
  const listRef = (0, import_react12.useRef)(null);
  const searchRowsRef = (0, import_react12.useRef)(null);
  const viewportRef = (0, import_react12.useRef)(null);
  const searchFieldRef = (0, import_react12.useRef)(null);
  const searchRef = (0, import_react12.useRef)(null);
  const hasSearch = search !== void 0;
  const hasSearchClear = search?.clearLabel !== void 0;
  const skipAutoFocusOnTouch = search?.skipAutoFocusOnTouch === true;
  const openedByTouch = (0, import_react12.useRef)(false);
  const menuId = (0, import_react12.useId)();
  const pointX = anchorPoint?.x;
  const pointY = anchorPoint?.y;
  const point = (0, import_react12.useMemo)(() => {
    if (pointX === void 0 || pointY === void 0) return void 0;
    const visualOrigin = open && typeof window.CSS !== "undefined" && window.CSS.supports("-webkit-backdrop-filter", "none");
    const viewport = visualOrigin ? window.visualViewport : void 0;
    return { x: pointX + (viewport?.offsetLeft ?? 0), y: pointY + (viewport?.offsetTop ?? 0) };
  }, [open, pointX, pointY]);
  (0, import_react12.useLayoutEffect)(() => {
    const trigger = returnFocus?.();
    if (!open || !contextual || trigger == null) return;
    const previous = trigger.getAttribute("aria-controls");
    trigger.setAttribute("aria-controls", [previous, menuId].filter(Boolean).join(" "));
    return () => {
      if (previous === null) trigger.removeAttribute("aria-controls");
      else trigger.setAttribute("aria-controls", previous);
    };
  }, [open, contextual, returnFocus, menuId]);
  const walkIndex = (0, import_react12.useRef)(null);
  const triggerRef = (0, import_react12.useRef)(null);
  const selectingWithTab = (0, import_react12.useRef)(false);
  const refocusAnchor = (0, import_react12.useCallback)((navigation = false) => {
    const remembered = triggerRef.current;
    const trigger = returnFocus?.() ?? (remembered?.isConnected ? remembered : anchorRef2?.current) ?? null;
    const target = trigger !== null && document.contains(trigger) && !trigger.disabled ? trigger : rootRef.current?.querySelector("button:not(:disabled)");
    if (target == null) return;
    if (navigation) target.focus();
    else focusWithoutRing(target);
  }, [anchorRef2, returnFocus]);
  const refocusAfterSelection = (0, import_react12.useCallback)(() => {
    const navigation = selectingWithTab.current;
    queueMicrotask(() => {
      if (openRef.current && exitingRef.current === void 0) return;
      const active = document.activeElement;
      if (active === null || active === document.body || listRef.current?.contains(active) === true || submenuEvents.current.contains(active)) refocusAnchor(navigation);
    });
  }, [refocusAnchor]);
  const exitingRef = (0, import_react12.useRef)(exiting);
  exitingRef.current = exiting;
  const openRef = (0, import_react12.useRef)(open);
  openRef.current = open;
  const submenu = useMenuSubmenu({ open: open && exiting === void 0, items, footer, listRef, searchRowsRef, refocusAnchor });
  const submenuEvents = (0, import_react12.useRef)(submenu);
  submenuEvents.current = submenu;
  const close = (0, import_react12.useRef)(onClose);
  close.current = onClose;
  const anchorName = `--dsh-menu-trigger-${menuId.replace(/[^\w-]/g, "")}`;
  const [externalAnchor, setExternalAnchor] = (0, import_react12.useState)(null);
  const positioned = !portal || anchorRef2 === void 0 || externalAnchor !== null;
  (0, import_react12.useEffect)(() => {
    if (!open || !portal || anchorRef2 === void 0) {
      setExternalAnchor(null);
      return;
    }
    const element = anchorRef2.current;
    setExternalAnchor(element);
    if (element === null) return;
    const previous = element.style.getPropertyValue("anchor-name");
    const priority = element.style.getPropertyPriority("anchor-name");
    element.style.setProperty("anchor-name", anchorName);
    return () => {
      element.style.setProperty("anchor-name", previous, priority);
    };
  });
  (0, import_react12.useEffect)(() => {
    if (!open || !portal || exiting !== void 0) return;
    const currentAnchor = () => returnFocus?.() ?? (anchorRef2 === void 0 ? rootRef.current : anchorRef2.current);
    const element = currentAnchor();
    if (element === null) return;
    let dismissed = false;
    const check = () => {
      const current = currentAnchor();
      if (dismissed || current !== null && current.isConnected && current.closest("[inert], [hidden]") === null) return;
      dismissed = true;
      close.current();
    };
    const observer = new MutationObserver(check);
    observer.observe(element.ownerDocument.documentElement, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["inert", "hidden"]
    });
    check();
    return () => {
      observer.disconnect();
    };
  }, [open, portal, exiting, anchorRef2, externalAnchor, returnFocus]);
  const { arm: armClose, cancel: cancelClose } = usePointerGrace(onClose);
  (0, import_react12.useEffect)(() => {
    if (!open) return;
    openedByTouch.current = touchModality();
    const active = document.activeElement;
    triggerRef.current = active instanceof HTMLElement && active !== document.body && (anchorRef2 !== void 0 || anchorPoint !== void 0 || rootRef.current?.contains(active) === true) ? active : null;
  }, [open]);
  (0, import_react12.useEffect)(() => {
    if (open && positioned && exiting === void 0 && hasSearch && !(skipAutoFocusOnTouch && openedByTouch.current) && !isBehindModal(triggerRef.current ?? rootRef.current)) {
      searchRef.current?.focus({ preventScroll: true });
    }
  }, [open, positioned, exiting, hasSearch, skipAutoFocusOnTouch]);
  (0, import_react12.useEffect)(() => {
    if (!open || !positioned || exiting !== void 0 || !autoFocus || hasSearch || listRef.current?.contains(document.activeElement) || submenu.contains(document.activeElement)) return;
    const first = menuButtons(listRef.current)[0];
    walkIndex.current = first === void 0 ? null : 0;
    if (first !== void 0) focusWithoutRing(first);
  }, [open, autoFocus, hasSearch, items.length, footer?.length, positioned, exiting]);
  (0, import_react12.useEffect)(() => {
    if (!open || exiting !== void 0) {
      walkIndex.current = null;
      return;
    }
    const composition = observeComposition(document);
    const onPointerDown = (e) => {
      if (!(e.target instanceof Node) || contextual && e.button === 2) return;
      if (rootRef.current?.contains(e.target) === true || anchorRef2?.current?.contains(e.target) === true) return;
      if (isExternalTrigger?.(e.target) === true) return;
      if (listRef.current?.contains(e.target) === true || submenuEvents.current.contains(e.target)) return;
      onClose();
    };
    const onOtherTrigger = (e) => {
      const trigger = e.target instanceof Element ? e.target.closest("[aria-haspopup]") : null;
      if (trigger === null || rootRef.current?.contains(trigger) === true || anchorRef2?.current?.contains(trigger) === true) return;
      if (isExternalTrigger?.(trigger) === true) return;
      if (listRef.current?.contains(trigger) === true || submenuEvents.current.contains(trigger)) return;
      onClose();
    };
    const onKeyDown = (e) => {
      if (composition.guards(e) || isBehindModal(triggerRef.current ?? rootRef.current) || e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey) return;
      const focused = document.activeElement;
      const inSearch = focused !== null && focused === searchRef.current;
      const onClearSearch = !inSearch && searchFieldRef.current?.contains(focused) === true;
      const insideList = listRef.current?.contains(focused) === true || submenuEvents.current.contains(focused);
      const anchored = focused === returnFocus?.() || anchorRef2?.current?.contains(focused) === true || rootRef.current?.contains(focused) === true || insideList || hasSearch && focused === triggerRef.current;
      if (inSearch && e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        if (!e.repeat) menuButtons(viewportRef.current).find((button) => button.getAttribute("role") === "menuitem" && button.getAttribute("aria-disabled") !== "true")?.click();
        return;
      }
      if (e.key === "Escape" && !e.shiftKey) {
        e.preventDefault();
        if (e.repeat) return;
        if (submenuEvents.current.returnToParent()) return;
        onClose();
        if (anchored || autoFocus) refocusAnchor();
      }
      if (e.key === "ArrowLeft" && anchored && submenuEvents.current.returnToParent()) {
        e.preventDefault();
        return;
      }
      if (e.key === "ArrowRight" && insideList && focused instanceof HTMLButtonElement && focused.getAttribute("aria-haspopup") === "menu") {
        e.preventDefault();
        focused.click();
        return;
      }
      if (e.key === "Tab") {
        const list3 = submenuEvents.current.activeList(focused);
        if (list3 === null || !anchored) return;
        if (!e.shiftKey && inSearch && hasSearchClear || e.shiftKey && onClearSearch) return;
        if (e.shiftKey) {
          e.preventDefault();
          onClose();
          refocusAnchor(true);
          return;
        }
        if (insideList && !inSearch && !onClearSearch) {
          if (focused instanceof Element && focused.getAttribute("role") === "menuitem") {
            e.preventDefault();
            if (focused.getAttribute("aria-disabled") === "true") {
              onClose();
              refocusAnchor(true);
              return;
            }
            selectingWithTab.current = true;
            try {
              focused.click();
            } finally {
              selectingWithTab.current = false;
            }
          }
          return;
        }
        const row = menuButtons(list3)[0];
        if (row === void 0) {
          if (inSearch || onClearSearch) {
            e.preventDefault();
            searchRef.current?.focus();
          }
          return;
        }
        e.preventDefault();
        row.focus();
        walkIndex.current = 0;
        return;
      }
      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
      if (inSearch && (e.key === "Home" || e.key === "End")) return;
      const list2 = submenuEvents.current.activeList(focused);
      if (list2 === null || !anchored) return;
      const buttons = menuButtons(list2);
      if (buttons.length === 0) return;
      const index = buttons.indexOf(focused);
      const from = index >= 0 ? index : inSearch || onClearSearch ? null : walkIndex.current;
      const next = e.key === "Home" ? 0 : e.key === "End" ? buttons.length - 1 : from === null ? e.key === "ArrowDown" ? 0 : buttons.length - 1 : (from + (e.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length;
      e.preventDefault();
      walkIndex.current = next;
      buttons[next]?.focus();
    };
    const onWindowBlur = () => {
      if (document.activeElement instanceof HTMLIFrameElement) onClose();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("click", onOtherTrigger, true);
    const onEscape = (event) => {
      if (event.key === "Escape") onKeyDown(event);
    };
    const onOtherKey = (event) => {
      if (event.key !== "Escape") onKeyDown(event);
    };
    document.addEventListener("keydown", onOtherKey);
    document.addEventListener("keydown", onEscape, true);
    window.addEventListener("blur", onWindowBlur);
    return () => {
      composition.dispose();
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("click", onOtherTrigger, true);
      document.removeEventListener("keydown", onOtherKey);
      document.removeEventListener("keydown", onEscape, true);
      window.removeEventListener("blur", onWindowBlur);
    };
  }, [open, onClose, autoFocus, hasSearch, hasSearchClear, contextual, exiting, anchorRef2, returnFocus, isExternalTrigger]);
  (0, import_react12.useLayoutEffect)(() => {
    if (exiting === "dismiss" && listRef.current?.contains(document.activeElement)) refocusAnchor();
  }, [exiting]);
  (0, import_react12.useEffect)(() => {
    if (!open) cancelClose();
  }, [open, cancelClose]);
  const itemColumns = menuIconColumns(items, contextual);
  const footerColumns = menuIconColumns(footer ?? [], contextual);
  const renderEntry = (entry, columns) => {
    if ("type" in entry) return renderMenuDecoration(entry);
    return /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
      MenuEntryRow,
      {
        entry,
        reserveIcon: columns.has(entry),
        selected: entry.id === selectedId || selectedIds?.includes(entry.id) === true,
        selection,
        submenu,
        onSelect
      },
      entry.id
    );
  };
  const rows = /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)(import_jsx_runtime11.Fragment, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { ref: viewportRef, className: Menu_default.viewport, role: "presentation", children: [
      items.map((entry) => renderEntry(entry, itemColumns)),
      children
    ] }),
    footer !== void 0 && footer.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("div", { className: Menu_default.footer, role: "presentation", children: footer.map((entry) => renderEntry(entry, footerColumns)) })
  ] });
  const visible = exiting === void 0 && !submenu.page;
  const searchRowsRole = visible && (items.length > 0 || children != null || !!footer?.length) ? "menu" : void 0;
  const cardStyle = {
    positionAnchor: portal ? anchorName : void 0,
    ...maxVisibleRows === void 0 ? {} : { "--dsh-menu-visible-rows": maxVisibleRows }
  };
  const updateSearch = (0, import_react12.useCallback)((value) => {
    if (viewportRef.current !== null) viewportRef.current.scrollTop = 0;
    search?.onChange(value);
  }, [search]);
  const clearSearch = (0, import_react12.useCallback)(() => {
    updateSearch("");
    searchRef.current?.focus({ preventScroll: true });
  }, [updateSearch]);
  const stopListClick = (0, import_react12.useCallback)((event) => {
    event.stopPropagation();
    const row = event.target instanceof Element ? event.target.closest('button[role="menuitem"]') : null;
    if (row !== null && row.getAttribute("aria-haspopup") !== "menu") refocusAfterSelection();
  }, [refocusAfterSelection]);
  const dismissFromContextMenu = (0, import_react12.useCallback)((event) => {
    event.preventDefault();
    event.stopPropagation();
    onClose();
  }, [onClose]);
  const collapseFromHover = (0, import_react12.useCallback)((event) => {
    if (menuHoverAllowed(event)) submenu.collapseFrom(event);
  }, [submenu]);
  const list = open && positioned && /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)(
    MenuSurface,
    {
      compact,
      id: contextual ? menuId : void 0,
      ref: listRef,
      className: clsx_default(Menu_default.list, listClassName, dense && Menu_default.denseList, compact && Menu_default.compactList, Menu_default.scrollable, submenu.page && Menu_default.parentPage, portal && Menu_default.portal, side === "top" && !portal && Menu_default.sideTop, align === "end" && !portal && Menu_default.alignEnd),
      style: cardStyle,
      "data-anchor-side": portal ? side : void 0,
      "data-anchor-align": portal ? align : void 0,
      "data-match-anchor-width": portal && minWidthFromAnchor ? "" : void 0,
      "data-menu-popup": visible && hasSearch ? "" : void 0,
      role: visible && !hasSearch ? "menu" : void 0,
      "aria-hidden": visible ? void 0 : true,
      "data-context-menu": contextual ? "" : void 0,
      phase: contextual ? exiting ?? "enter" : void 0,
      onClick: stopListClick,
      onContextMenu: contextual ? dismissFromContextMenu : void 0,
      onPointerOver: collapseFromHover,
      onFocus: submenu.collapseFrom,
      children: [
        submenu.entry !== void 0 && /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("span", { "aria-hidden": "true", className: Menu_default.submenuAnchor, style: { anchorName: submenu.parentAnchor } }),
        search === void 0 ? rows : /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)(import_jsx_runtime11.Fragment, { children: [
          /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
            SearchField,
            {
              inputRef: searchRef,
              rootRef: searchFieldRef,
              className: Menu_default.search,
              role: "searchbox",
              "aria-label": search.label,
              placeholder: search.label,
              value: search.value,
              onChange: updateSearch,
              clearLabel: search.clearLabel,
              onClear: clearSearch
            }
          ),
          search.emptyMessage !== void 0 && items.length === 0 && /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("div", { role: "status", className: Menu_default.searchStatus, children: search.emptyMessage }),
          /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("div", { ref: searchRowsRef, className: Menu_default.searchRows, role: searchRowsRole, children: rows })
        ] })
      ]
    }
  );
  return /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)(
    "span",
    {
      ref: rootRef,
      className: clsx_default(Menu_default.root, className),
      style: { anchorName: anchorRef2 === void 0 ? anchorName : void 0, ...point === void 0 ? {} : {
        position: "fixed",
        left: point.x,
        top: point.y,
        width: 0,
        height: 0
      } },
      onPointerEnter: closeOnPointerLeave ? cancelClose : void 0,
      onPointerLeave: closeOnPointerLeave ? (event) => {
        if (open && menuHoverAllowed(event)) armClose();
      } : void 0,
      children: [
        anchor,
        portal ? list !== false && (0, import_react_dom5.createPortal)(list, document.body) : list,
        open && exiting === void 0 && submenu.entry !== void 0 && /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
          SubmenuPanel,
          {
            entry: submenu.entry,
            submenu,
            compact,
            dense,
            contextual,
            backLabel: submenuBackLabel ?? submenu.entry.label,
            onSelect,
            onClose,
            afterSelection: refocusAfterSelection
          },
          submenu.entry.id
        )
      ]
    }
  );
}
