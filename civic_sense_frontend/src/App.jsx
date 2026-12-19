import { BrowserRouter, Routes, Route } from "react-router-dom";
import { lazy, Suspense } from "react";

const Login = lazy(() => import("./pages/Login"));
const Register = lazy(() => import("./pages/Register"));
const Citizen = lazy(() => import("./pages/Citizen"));
const Officer = lazy(() => import("./pages/Officer"));
const Contractor = lazy(() => import("./pages/Contractor"));
const Complaint = lazy(() => import("./pages/Complaint"));
const NearbyComplaints = lazy(() => import("./pages/NearbyComplaints"));
const ReportDetails = lazy(() => import("./pages/ReportDetails"));

const CityMap = lazy(() => import("./pages/CityMap"));

function App() {
    return (
        <BrowserRouter>
            <Suspense fallback={<p role="status">Loading...</p>}><Routes>

                <Route path="/" element={<Login />} />

                <Route path="/register" element={<Register />} />

                <Route path="/citizen" element={<Citizen />} />
                <Route path="/map" element={<Suspense fallback={<p>Loading city map…</p>}><CityMap /></Suspense>} />

                <Route path="/officer" element={<Officer />} />

                <Route path="/contractor" element={<Contractor />} />

                <Route path="/complaint" element={<Complaint />} />

                <Route
                    path="/nearby-complaints"
                    element={<NearbyComplaints />}
                />
                <Route
                    path="/report/:id"
                    element={<ReportDetails />}
                />

            </Routes></Suspense>
        </BrowserRouter>
    );
}

export default App;
