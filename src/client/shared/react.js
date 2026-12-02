/**
 * React bindings shared by every browser-half module.
 *
 * The plugin never bundles React: the loader hands the host's copy to the
 * factory, and these aliases are that copy. Keeping them in one module means a
 * feature module that moves out of `entry.js` does not restate the
 * `useLayoutEffect` fallback, and the aliases stay identical everywhere.
 * @module dsh-pdf-workbench/client/shared/react
 */
import React from 'react'

const h = React.createElement
const useState = React.useState
const useEffect = React.useEffect
const useCallback = React.useCallback
const useMemo = React.useMemo
const useRef = React.useRef
const useLayoutEffect = typeof React.useLayoutEffect === 'function' ? React.useLayoutEffect : React.useEffect

export { h, useState, useEffect, useCallback, useMemo, useRef, useLayoutEffect }
