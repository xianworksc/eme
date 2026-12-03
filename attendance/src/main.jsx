import React from "react"
import ReactDOM from "react-dom/client"
import App from "./App.jsx"
import "@fontsource/source-sans-3/300.css"
import "@fontsource/source-sans-3/400.css"
import "@fontsource/source-sans-3/600.css"
import "@fontsource/source-sans-3/700.css"
import "./index.css"
import { applyUiTheme, fetchSystemUiTheme, getCachedUiTheme } from "./utils/uiTheme"

// Apply the last known system theme immediately to avoid a flash of the wrong
// theme, then refresh it from the server (an admin may have changed it).
applyUiTheme(getCachedUiTheme())
fetchSystemUiTheme()

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
