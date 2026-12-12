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

/** @type {typeof React.createElement} */
const h = React.createElement
/** @type {typeof React.useState} */
const useState = React.useState
/** @type {typeof React.useEffect} */
const useEffect = React.useEffect
/** @type {typeof React.useCallback} */
const useCallback = React.useCallback
/** @type {typeof React.useMemo} */
const useMemo = React.useMemo
/** @type {typeof React.useRef} */
const useRef = React.useRef
/** The host's `useLayoutEffect`, falling back to `useEffect` when it is absent. @type {typeof React.useEffect} */
const useLayoutEffect = typeof React.useLayoutEffect === 'function' ? React.useLayoutEffect : React.useEffect

export { h, useState, useEffect, useCallback, useMemo, useRef, useLayoutEffect }
