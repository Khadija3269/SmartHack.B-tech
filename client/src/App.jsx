import { BrowserRouter, Routes, Route } from "react-router-dom";
import Archive from "./components/Archive.jsx";
import About from "./components/About.jsx";
import AdminDashboard from "./components/AdminDashboard.jsx";
import ChangePassword from "./components/ChangePassword.jsx";
import Confirmation from "./components/Confirmation.jsx";
import CreateHackathon from "./components/CreateHackathon.jsx";
import EvaluationSubmitted from "./components/EvaluationSubmitted.jsx";
import Evaluation from "./components/Evaluation.jsx";
import HackathonCreated from "./components/HackathonCreated.jsx";
import HackathonDetails from "./components/HackathonDetails.jsx";
import Leaderboard from "./components/Leaderboard.jsx";
import Hackathons from "./components/Hackathons.jsx";
import History from "./components/History.jsx";
import Home from "./components/Home.jsx";
import JudgeDashboard from "./components/JudgeDashboard.jsx";
import Login from "./components/Login.jsx";
import ManageCategories from "./components/ManageCategories.jsx";
import ManageHackathons from "./components/ManageHackathons.jsx";
import ManageUsers from "./components/ManageUsers.jsx";
import MentorDashboard from "./components/MentorDashboard.jsx";
import OrganizerDashboard from "./components/OrganizerDashboard.jsx";
import ParticipantDashboard from "./components/ParticipantDashboard.jsx";
import RecoverPassword from "./components/RecoverPassword.jsx";
import Register from "./components/Register.jsx";
import Reports from "./components/Reports.jsx";
import Settings from "./components/Settings.jsx";
import SubmitProject from "./components/SubmitProject.jsx";
import UsersSummary from "./components/UsersSummary.jsx";
import VerifyCode from "./components/VerifyCode.jsx";
import ViewSubmissions from "./components/ViewSubmissions.jsx";
import ScoringConfig from "./components/ScoringConfig.jsx";
import TeamSearch from "./components/TeamSearch.jsx";
import JudgeAssignments from "./components/JudgeAssignments.jsx";
import MentorHistory from "./components/MentorHistory.jsx";
import JudgeHistory from "./components/JudgeHistory.jsx";
import MentorAssignments from "./components/MentorAssignments.jsx";
import MentorResources from "./components/MentorResources.jsx";
import Certificates from "./components/Certificates.jsx";
import VerifyCertificate from "./components/VerifyCertificate.jsx";
import CategoryStaff from "./components/CategoryStaff.jsx";

import Calendar from "./components/Calendar.jsx";
import { FaqChatbot } from "./components/FaqChatbot.jsx";

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/archive" element={<Archive />} />
        <Route path="/about" element={<About />} />
        <Route path="/admin-dashboard" element={<AdminDashboard />} />
        <Route path="/change-password" element={<ChangePassword />} />
        <Route path="/confirmation" element={<Confirmation />} />
        <Route path="/create-hackathon" element={<CreateHackathon />} />
        <Route path="/evaluation-submitted" element={<EvaluationSubmitted />} />
        <Route path="/evaluation" element={<Evaluation />} />
        <Route path="/hackathon-created" element={<HackathonCreated />} />
        <Route path="/hackathon-details/:id" element={<HackathonDetails />} />
        <Route path="/leaderboard" element={<Leaderboard />} />
        <Route path="/hackathons" element={<Hackathons />} />
        <Route path="/calendar" element={<Calendar />} />
        <Route path="/history" element={<History />} />
        <Route path="/" element={<Home />} />
        <Route path="/judge-dashboard" element={<JudgeDashboard />} />
        <Route path="/login" element={<Login />} />
        <Route path="/manage-categories" element={<ManageCategories />} />
        <Route path="/manage-hackathons" element={<ManageHackathons />} />
        <Route path="/manage-users" element={<ManageUsers />} />
        <Route path="/mentor-dashboard" element={<MentorDashboard />} />
        <Route path="/organizer-dashboard" element={<OrganizerDashboard />} />
        <Route path="/participant-dashboard" element={<ParticipantDashboard />} />
        <Route path="/recover-password" element={<RecoverPassword />} />
        <Route path="/register" element={<Register />} />
        <Route path="/reports" element={<Reports />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/submit-project" element={<SubmitProject />} />
        <Route path="/users-summary" element={<UsersSummary />} />
        <Route path="/verify-code" element={<VerifyCode />} />
        <Route path="/view-submissions" element={<ViewSubmissions />} />
        <Route path="/scoring-config" element={<ScoringConfig />} />
        <Route path="/team-search" element={<TeamSearch />} />
        <Route path="/judge-assignments" element={<JudgeAssignments />} />
        <Route path="/mentor-history" element={<MentorHistory />} />
        <Route path="/judge-history" element={<JudgeHistory />} />
        <Route path="/mentor-assignments" element={<MentorAssignments />} />
        <Route path="/mentor-resources/:id" element={<MentorResources />} />
        <Route path="/certificates" element={<Certificates />} />
        <Route path="/verify-certificate/:code" element={<VerifyCertificate />} />
        <Route path="/judges-mentors" element={<CategoryStaff />} />
      </Routes>
      <FaqChatbot />
    </BrowserRouter>
  );
}
