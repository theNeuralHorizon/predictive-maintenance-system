import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
    Activity,
    AlertTriangle,
    Thermometer,
    Settings,
    ShieldCheck,
    Zap,
    RefreshCcw,
    Terminal,
    Cpu,
    Fan,
    X,
    Save,
    Play,
    Pause,
    AlertOctagon,
    Factory,
    Download,
    Wrench,
    Info,
    CheckCircle2,
    BarChart3,
    Database,
    ChevronRight,
    BrainCircuit,
    LogOut
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { getDriftReport, getFeatureImportance, predictFailure } from '../services/api';
import { explain, nextReading, powerInWatts } from '../services/machines';
import {
    LineChart,
    Line,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    ResponsiveContainer,
    AreaChart,
    Area,
    BarChart,
    Bar,
    Cell
} from 'recharts';

/**
 * SteelPulse dashboard. The machines are simulated in services/machines.js.
 * Every prediction, weight and drift value comes from the API.
 */

const Dashboard = () => {
    // --- STATE ---
    const [history, setHistory] = useState([]);
    const [activeTab, setActiveTab] = useState('overview');
    const [isSettingsOpen, setIsSettingsOpen] = useState(false);
    const [isInfoOpen, setIsInfoOpen] = useState(false);
    const { user, logout } = useAuth();
    const [selectedMachine, setSelectedMachine] = useState("M14860");
    const [toasts, setToasts] = useState([]);
    const [apiError, setApiError] = useState(null);
    const [featureImportance, setFeatureImportance] = useState([]);
    const [drift, setDrift] = useState(null);
    const toolChanged = useRef(false);
    const readingCount = useRef(0);

    // --- CONFIG ---
    const [config, setConfig] = useState({
        pollInterval: 2000,
        healthThreshold: 30,
        driftThreshold: 0.05,
        isPaused: false,
        forceFailure: false
    });

    // --- HELPERS ---
    const addToast = (message, type = 'info') => {
        const id = crypto.randomUUID();
        setToasts(prev => [...prev, { id, message, type }]);
        setTimeout(() => setToasts(prev => prev.filter(t => t.id !== id)), 4000);
    };

    const handleToolChange = () => {
        toolChanged.current = true;
        setConfig(p => ({ ...p, forceFailure: false }));
        addToast(`Simulated a tool change on ${selectedMachine}.`, 'success');
    };

    const handleMachineChange = (machine) => {
        setSelectedMachine(machine);
        setHistory([]);
    };

    // --- PREDICTION LOOP ---
    const latestReading = history[history.length - 1]?.sensor_data;
    const latestReadingRef = useRef(latestReading);
    useEffect(() => {
        latestReadingRef.current = latestReading;
    }, [latestReading]);

    useEffect(() => {
        if (config.isPaused) return;
        let stopped = false;
        let timer;

        // The next reading waits for the last answer, so a slow service never
        // builds up a queue and answers cannot arrive out of order.
        const step = async () => {
            const previous = latestReadingRef.current;
            const start = toolChanged.current && previous ? { ...previous, tool_wear: 0 } : previous;
            toolChanged.current = false;
            const reading = nextReading(start, { machine: selectedMachine, fault: config.forceFailure });

            let result = null;
            let failure = null;
            try {
                result = await predictFailure({
                    udi: ++readingCount.current,
                    air_temperature: reading.air_temp,
                    process_temperature: reading.process_temp,
                    rotational_speed: reading.rpm,
                    torque: reading.torque,
                    tool_wear: reading.tool_wear
                });
            } catch (error) {
                failure = error.status === 401
                    ? 'Your sign-in has expired. Log out and sign in again to get predictions.'
                    : 'The prediction service did not return a result. Trying again.';
            }
            if (stopped) return;

            setApiError(failure);
            setHistory(prev => [...prev.slice(-24), {
                timestamp: new Date().toLocaleTimeString(),
                sensor_data: reading,
                result
            }]);
            if (result?.anomaly) addToast('Isolation Forest flagged this reading as unusual', 'error');
            // An empty or tiny poll rate must not flood the service.
            timer = setTimeout(step, Math.max(250, config.pollInterval || 2000));
        };

        step();
        return () => {
            stopped = true;
            clearTimeout(timer);
        };
    }, [config.pollInterval, config.isPaused, config.forceFailure, selectedMachine]);

    const isConnected = history.length > 0 && !apiError;
    useEffect(() => {
        if (!isConnected) return;
        getFeatureImportance().then(setFeatureImportance).catch(() => setFeatureImportance([]));
    }, [isConnected]);

    const loadDrift = () => getDriftReport().then(setDrift).catch(() => setDrift(null));

    const openTab = (tab) => {
        setActiveTab(tab);
        if (tab === 'drift') loadDrift();
    };

    // --- DERIVED STATE ---
    const currentJson = useMemo(() => history[history.length - 1], [history]);

    const anomalyStats = useMemo(() => {
        if (history.length === 0) return { freq: 0, last: 'N/A' };
        const recent = history.filter(h => h.result).slice(-20);
        if (recent.length === 0) return { freq: 0, last: 'N/A' };
        const flagged = recent.filter(h => h.result.anomaly);
        const lastAnomaly = flagged.length > 0 ? flagged[flagged.length - 1].timestamp : 'None';
        return {
            freq: (flagged.length / recent.length) * 100,
            last: lastAnomaly
        };
    }, [history]);

    const currentStatus = useMemo(() => {
        if (!currentJson) return null;
        if (!currentJson.result) return { label: 'NO RESULT', color: 'text-amber-500', bg: 'bg-amber-500/10', border: 'border-amber-500/30', isBad: false };
        const { failure_probability, prediction } = currentJson.result;
        const health = (1 - failure_probability) * 100;

        if (prediction === 1 || health < config.healthThreshold) return { label: 'CRITICAL', color: 'text-rose-500', bg: 'bg-rose-500/10', border: 'border-rose-500/30', isBad: true };
        if (health < 70) return { label: 'WARNING', color: 'text-amber-500', bg: 'bg-amber-500/10', border: 'border-amber-500/30', isBad: true };
        return { label: 'OPTIMAL', color: 'text-emerald-500', bg: 'bg-emerald-500/10', border: 'border-emerald-500/30', isBad: false };
    }, [currentJson, config.healthThreshold]);

    // --- EXPORT ---
    const handleExport = () => {
        if (history.length === 0) return;
        const headers = ["Timestamp", "Machine (simulated)", "Air Temp", "Process Temp", "RPM", "Torque", "Tool Wear", "Failure Prob", "Failure Predicted", "Anomaly"];
        const csvContent = [
            headers.join(","),
            ...history.map(h => [
                h.timestamp, h.sensor_data.product_id, h.sensor_data.air_temp, h.sensor_data.process_temp,
                h.sensor_data.rpm, h.sensor_data.torque, h.sensor_data.tool_wear, h.result?.failure_probability.toFixed(4) ?? '',
                h.result?.prediction ?? '', h.result?.anomaly ?? ''
            ].join(","))
        ].join("\n");
        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const link = document.createElement("a");
        link.href = URL.createObjectURL(blob);
        link.download = `steelpulse_logs_${selectedMachine}_${new Date().toISOString().slice(0, 19)}.csv`;
        link.click();
    };

    if (!currentJson) {
        return (
            <div className="min-h-screen bg-[#060608] flex items-center justify-center">
                <div className="text-blue-500 flex items-center gap-3 font-bold animate-pulse text-xs tracking-[0.3em]">
                    <Activity className="animate-spin" /> WAITING FOR THE PREDICTION SERVICE...
                </div>
            </div>
        );
    }

    return (
        <div className="min-h-screen bg-[#060608] text-slate-300 font-sans selection:bg-blue-500/30 relative overflow-hidden">

            {/* --- TOAST CONTAINER --- */}
            <div className="fixed bottom-8 right-8 z-[200] flex flex-col gap-3 pointer-events-none">
                {toasts.map(toast => (
                    <div key={toast.id} className={`pointer-events-auto px-4 py-3 rounded-xl border shadow-2xl flex items-center gap-3 animate-in slide-in-from-right fade-in duration-300 ${toast.type === 'error' ? 'bg-[#0d0d0f] border-rose-500/50 text-rose-200' :
                        toast.type === 'warning' ? 'bg-[#0d0d0f] border-amber-500/50 text-amber-200' :
                            'bg-[#0d0d0f] border-emerald-500/50 text-emerald-200'
                        }`}>
                        {toast.type === 'error' && <Zap className="w-4 h-4 text-rose-500" />}
                        {toast.type === 'warning' && <AlertTriangle className="w-4 h-4 text-amber-500" />}
                        {toast.type === 'success' && <CheckCircle2 className="w-4 h-4 text-emerald-500" />}
                        <span className="text-xs font-bold">{toast.message}</span>
                    </div>
                ))}
            </div>

            {/* --- SETTINGS MODAL --- */}
            {isSettingsOpen && (
                <div className="fixed inset-0 z-[100] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-[#0d0d0f] border border-white/10 w-full max-w-lg rounded-3xl shadow-2xl shadow-black overflow-hidden animate-in fade-in zoom-in duration-200">
                        <div className="p-6 border-b border-white/5 flex justify-between items-center">
                            <h2 className="text-xl font-black text-white uppercase italic tracking-tighter flex items-center gap-2">
                                <Settings className="w-5 h-5 text-slate-400" /> Control Plane
                            </h2>
                            <button onClick={() => setIsSettingsOpen(false)} className="p-2 hover:bg-white/5 rounded-full transition-colors"><X className="w-5 h-5 text-slate-400" /></button>
                        </div>
                        <div className="p-8 space-y-8">
                            <div className="space-y-4">
                                <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">Readings</p>
                                <div>
                                    <div>
                                        <label className="text-xs font-bold text-slate-400 mb-2 block">Poll Rate (ms)</label>
                                        <input type="number" value={config.pollInterval} onChange={(e) => setConfig(p => ({ ...p, pollInterval: parseInt(e.target.value) }))} className="w-full bg-black/20 border border-white/10 rounded-xl px-4 py-2 text-sm text-white font-mono outline-none" />
                                    </div>
                                </div>
                            </div>
                            <div className="space-y-4">
                                <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">Alert Sensitivity</p>
                                <div className="space-y-4">
                                    <div className="flex justify-between text-xs font-bold text-slate-400"><span>Health Threshold</span><span className="text-rose-400">{config.healthThreshold}%</span></div>
                                    <input type="range" min="10" max="60" value={config.healthThreshold} onChange={(e) => setConfig(p => ({ ...p, healthThreshold: parseInt(e.target.value) }))} className="w-full h-1 bg-white/10 rounded-lg appearance-none cursor-pointer accent-rose-500" />
                                    <div className="flex justify-between text-xs font-bold text-slate-400"><span>Drift P-Value</span><span className="text-blue-400">{config.driftThreshold}</span></div>
                                    <input type="range" min="0.01" max="0.1" step="0.01" value={config.driftThreshold} onChange={(e) => setConfig(p => ({ ...p, driftThreshold: parseFloat(e.target.value) }))} className="w-full h-1 bg-white/10 rounded-lg appearance-none cursor-pointer accent-blue-500" />
                                </div>
                            </div>
                            <div className="p-4 rounded-2xl bg-amber-500/5 border border-amber-500/20">
                                <p className="text-[10px] font-black uppercase tracking-widest text-amber-500 mb-4 flex items-center gap-2"><AlertOctagon className="w-3 h-3" /> Simulation Overrides</p>
                                <div className="flex items-center gap-4">
                                    <button onClick={() => setConfig(p => ({ ...p, isPaused: !p.isPaused }))} className="flex-1 py-3 bg-white/5 hover:bg-white/10 rounded-xl text-xs font-bold uppercase tracking-widest transition-all flex items-center justify-center gap-2">
                                        {config.isPaused ? <Play className="w-4 h-4 text-emerald-500" /> : <Pause className="w-4 h-4 text-amber-500" />} {config.isPaused ? "Resume" : "Pause"}
                                    </button>
                                    <button onClick={() => setConfig(p => ({ ...p, forceFailure: !p.forceFailure }))} className={`flex-1 py-3 rounded-xl text-xs font-bold uppercase tracking-widest transition-all flex items-center justify-center gap-2 ${config.forceFailure ? 'bg-rose-500 text-white' : 'bg-white/5 hover:bg-rose-500/20 text-slate-400 hover:text-rose-400'}`}>
                                        <Zap className="w-4 h-4" /> {config.forceFailure ? "Injecting..." : "Inject Fault"}
                                    </button>
                                </div>
                            </div>

                            {/* --- NEW DOWNLOAD LOGS IN SETTINGS --- */}
                            <div className="pt-4 border-t border-white/5">
                                <button
                                    onClick={handleExport}
                                    className="w-full py-3 bg-white/5 hover:bg-white/10 rounded-xl text-xs font-bold uppercase tracking-widest transition-all flex items-center justify-center gap-2 text-slate-300 hover:text-white"
                                >
                                    <Download className="w-4 h-4" /> Download Telemetry Logs
                                </button>
                            </div>
                        </div>
                        <div className="p-6 bg-black/20 border-t border-white/5 flex justify-end">
                            <button onClick={() => setIsSettingsOpen(false)} className="px-6 py-3 bg-white text-black rounded-xl text-xs font-black uppercase tracking-widest hover:bg-slate-200 transition-colors flex items-center gap-2"><Save className="w-4 h-4" /> Apply</button>
                        </div>
                    </div>
                </div>
            )}

            {/* --- INFO MODAL --- */}
            {isInfoOpen && (
                <div className="fixed inset-0 z-[100] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-[#0d0d0f] border border-white/10 w-full max-w-2xl rounded-3xl shadow-2xl p-8 animate-in fade-in zoom-in duration-200">
                        <div className="flex justify-between items-start mb-8">
                            <div>
                                <h2 className="text-2xl font-black text-white uppercase italic tracking-tighter">System Architecture</h2>
                                <p className="text-sm text-slate-500 mt-1">SteelPulse Predictive Maintenance Pipeline</p>
                            </div>
                            <button onClick={() => setIsInfoOpen(false)} className="p-2 hover:bg-white/5 rounded-full"><X className="w-6 h-6 text-slate-400" /></button>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                            <div className="p-5 rounded-2xl bg-white/5 border border-white/10">
                                <h3 className="text-sm font-bold text-white mb-2 flex items-center gap-2"><Cpu className="w-4 h-4 text-blue-400" /> Failure Classification</h3>
                                <p className="text-xs text-slate-400 leading-relaxed">
                                    Model: Random Forest Classifier (Sklearn)<br />
                                    Training: Balanced Class Weights<br />
                                    Input: One set of five sensor readings<br />
                                    Output: Probability of failure (0-1)
                                </p>
                            </div>
                            <div className="p-5 rounded-2xl bg-white/5 border border-white/10">
                                <h3 className="text-sm font-bold text-white mb-2 flex items-center gap-2"><ShieldCheck className="w-4 h-4 text-amber-400" /> Anomaly Detection</h3>
                                <p className="text-xs text-slate-400 leading-relaxed">
                                    Model: Isolation Forest<br />
                                    Strategy: Unsupervised Outlier Detection<br />
                                    Contamination: 5%<br />
                                    Output: Unusual or normal
                                </p>
                            </div>
                            <div className="p-5 rounded-2xl bg-white/5 border border-white/10">
                                <h3 className="text-sm font-bold text-white mb-2 flex items-center gap-2"><Activity className="w-4 h-4 text-emerald-400" /> Drift Detection</h3>
                                <p className="text-xs text-slate-400 leading-relaxed">
                                    Method: Kolmogorov-Smirnov (KS) Test<br />
                                    Reference: Training set baseline (1,000 rows)<br />
                                    Trigger: P-Value &lt; 0.05 implies distribution shift
                                </p>
                            </div>
                            <div className="p-5 rounded-2xl bg-white/5 border border-white/10">
                                <h3 className="text-sm font-bold text-white mb-2 flex items-center gap-2"><Database className="w-4 h-4 text-purple-400" /> Data Schema</h3>
                                <p className="text-xs text-slate-400 leading-relaxed">
                                    Source: AI4I 2020 Predictive Maintenance Dataset<br />
                                    Sensors: Air Temp, Process Temp, RPM, Torque, Tool Wear<br />
                                    Readings on this page: Simulated in your browser<br />
                                    Target: Machine Failure (Binary)
                                </p>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* --- HEADER --- */}
            <header className="border-b border-white/5 bg-[#0a0a0c]/90 backdrop-blur-xl sticky top-0 z-50">
                <div className="max-w-[1600px] mx-auto px-8 py-5 flex items-center justify-between">
                    <div className="flex items-center gap-4">
                        <div className="w-12 h-12 bg-white flex items-center justify-center rounded-2xl shadow-[0_0_20px_rgba(255,255,255,0.1)]">
                            <Activity className="text-black w-7 h-7 stroke-[2.5px]" />
                        </div>
                        <div>
                            <h1 className="text-xl font-black tracking-tighter text-white uppercase italic">SteelPulse</h1>
                            <div className="flex items-center gap-2">
                                <span className={`w-2 h-2 rounded-full ${config.isPaused || apiError ? 'bg-amber-500' : 'bg-emerald-500 animate-pulse'}`} />
                                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-[0.2em]">
                                    {config.isPaused ? "Paused" : apiError ? "No predictions" : "Simulated machines, real model"}
                                </span>
                            </div>
                        </div>
                    </div>

                    <div className="flex items-center gap-4">
                        <div className="bg-white/5 border border-white/10 rounded-xl px-4 py-2 flex items-center gap-3">
                            <Terminal className="w-4 h-4 text-blue-400" />
                            <span className="text-xs font-mono text-blue-400 font-bold tracking-widest">{currentJson.timestamp}</span>
                        </div>

                        <div className="hidden md:flex items-center bg-white/5 border border-white/10 rounded-xl px-2">
                            <Factory className="w-4 h-4 text-slate-400 ml-2" />
                            <select value={selectedMachine} onChange={(e) => handleMachineChange(e.target.value)} className="bg-transparent text-xs font-bold text-white uppercase tracking-wider py-2.5 pl-2 pr-4 outline-none cursor-pointer">
                                <option value="M14860" className="bg-[#0d0d0f]">Machine M14860</option>
                                <option value="L47180" className="bg-[#0d0d0f]">Machine L47180</option>
                                <option value="H29420" className="bg-[#0d0d0f]">Machine H29420</option>
                            </select>
                        </div>

                        <button onClick={() => setIsSettingsOpen(true)} className={`p-2.5 rounded-xl border transition-all ${isSettingsOpen ? 'bg-blue-600 border-blue-500 text-white' : 'bg-white/5 hover:bg-white/10 border-white/10 text-slate-400'}`}>
                            <Settings className="w-5 h-5" />
                        </button>

                        <a href="/simulator" className="px-4 py-2.5 bg-indigo-500/20 text-indigo-400 hover:bg-indigo-500 hover:text-white border border-indigo-500/30 rounded-xl text-xs font-black uppercase tracking-widest transition-all">
                            RNN Sim
                        </a>

                        <div className="flex items-center gap-2 pl-4 border-l border-white/10">
                            {user && (
                                <div className="flex items-center gap-3">
                                    <div className="text-right hidden sm:block">
                                        <div className="flex items-center justify-end gap-2">
                                            <p className="text-xs font-bold text-white">{user.name}</p>
                                            {user.role === 'admin' && (
                                                <span className="px-1.5 py-0.5 rounded bg-rose-500 text-white text-[8px] font-black uppercase tracking-wider">ADMIN</span>
                                            )}
                                        </div>
                                        <p className="text-[9px] text-slate-500 uppercase font-black tracking-wider">{user.provider}</p>
                                    </div>
                                    <button onClick={logout} className="p-2.5 rounded-xl bg-white/5 hover:bg-rose-500/20 hover:text-rose-400 border border-white/10 text-slate-400 transition-all" title="Logout">
                                        <LogOut className="w-5 h-5" />
                                    </button>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            </header>

            <main className="max-w-[1600px] mx-auto p-8 space-y-8">
                {apiError && (
                    <div role="alert" className="w-full py-3 px-6 bg-amber-500/10 border border-amber-500/20 rounded-2xl text-center">
                        <p className="text-sm font-bold text-amber-400"><AlertTriangle className="w-4 h-4 inline-block mb-0.5 mr-2" />{apiError}</p>
                    </div>
                )}

                {config.forceFailure && (
                    <div className="w-full py-2 bg-rose-500/10 border border-rose-500/20 rounded-2xl text-center">
                        <p className="text-xs font-black text-rose-500 uppercase tracking-[0.3em] animate-pulse"><AlertTriangle className="w-3 h-3 inline-block mb-0.5 mr-2" /> Manual Failure Injection Active</p>
                    </div>
                )}

                {/* --- EXPLANATION --- */}
                <div className="w-full p-8 rounded-[2.5rem] border border-white/5 bg-[#0d0d0f]">
                    <span className="text-[10px] font-black uppercase tracking-widest text-slate-500 flex items-center gap-2 mb-6">
                        <BrainCircuit className="w-3 h-3 text-indigo-400" /> What this reading means
                    </span>
                    <p className="text-sm leading-relaxed font-medium text-slate-300">{explain(currentJson)}</p>
                </div>

                {/* --- METRICS GRID --- */}
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8">
                    {/* Health Score */}
                    <div className={`p-8 rounded-[2.5rem] border transition-all duration-500 ${currentStatus.bg} ${currentStatus.border} relative group`}>
                        <div className="flex justify-between items-start mb-6">
                            <span className="text-[10px] font-black uppercase tracking-widest text-slate-500 font-bold">Machine Condition</span>
                            <ShieldCheck className={currentStatus.color} />
                        </div>
                        <div className="flex items-baseline gap-2">
                            <span className={`text-6xl font-black tracking-tighter ${currentStatus.color}`}>
                                {currentJson.result ? `${((1 - currentJson.result.failure_probability) * 100).toFixed(0)}%` : '--'}
                            </span>
                            <span className={`text-xs font-black ${currentStatus.color}`}>{currentStatus.label}</span>
                        </div>

                        {/* --- REPAIR ACTION BUTTON --- */}
                        {currentStatus.isBad && (
                            <button
                                onClick={handleToolChange}
                                className="mt-6 w-full py-3 bg-white text-black rounded-xl text-xs font-black uppercase tracking-widest hover:bg-slate-200 transition-all flex items-center justify-center gap-2 animate-in fade-in slide-in-from-bottom-2 shadow-lg"
                            >
                                <Wrench className="w-4 h-4" /> Simulate Tool Change
                            </button>
                        )}

                        {currentStatus.label === 'OPTIMAL' && (
                            <div className="mt-6 flex flex-wrap gap-2">
                                <span className="px-2 py-1 rounded-md bg-emerald-500/20 text-emerald-400 text-[9px] font-black uppercase tracking-tighter">No failure predicted</span>
                            </div>
                        )}
                    </div>

                    {/* Anomaly Watch */}
                    <div className="p-8 rounded-[2.5rem] border border-white/5 bg-[#0d0d0f] relative overflow-hidden flex flex-col justify-between">
                        <div className="relative z-10">
                            <div className="flex justify-between items-start mb-6">
                                <span className="text-[10px] font-black uppercase tracking-widest text-slate-500 font-bold">Anomaly Engine</span>
                                <Zap className={currentJson.result?.anomaly ? "text-amber-400 fill-amber-400" : "text-slate-700"} />
                            </div>
                            {currentJson.result?.anomaly ? (
                                <div className="space-y-1">
                                    <p className="text-2xl font-black text-amber-400 uppercase tracking-tight italic leading-none">Outlier Flagged</p>
                                </div>
                            ) : (
                                <div className="space-y-1">
                                    <p className="text-xl font-black text-slate-300 uppercase tracking-tight italic leading-none">{currentJson.result ? 'Nominal State' : 'No Result'}</p>
                                </div>
                            )}
                        </div>
                        <div className="mt-6 pt-4 border-t border-white/5 grid grid-cols-2 gap-4 relative z-10">
                            <div>
                                <p className="text-[8px] font-black uppercase tracking-widest text-slate-600 mb-1">Frequency</p>
                                <p className="text-sm font-black text-slate-200">{anomalyStats.freq.toFixed(0)}%</p>
                            </div>
                            <div>
                                <p className="text-[8px] font-black uppercase tracking-widest text-slate-600 mb-1">Last Outlier</p>
                                <p className="text-sm font-black text-slate-200 truncate">{anomalyStats.last}</p>
                            </div>
                        </div>
                        <div className="absolute -bottom-4 -right-4 opacity-[0.03]">
                            <Zap className="w-24 h-24 text-white" />
                        </div>
                    </div>

                    {/* Torque-RPM Correlation */}
                    <div className="p-8 rounded-[2.5rem] border border-white/5 bg-[#0d0d0f]">
                        <div className="flex justify-between items-start mb-6">
                            <span className="text-[10px] font-black uppercase tracking-widest text-slate-500 font-bold">Mechanical Load</span>
                            <Fan className="text-blue-500 animate-spin-slow" />
                        </div>
                        <div className="space-y-1">
                            <p className="text-3xl font-black text-white italic">{currentJson.sensor_data.rpm} <span className="text-sm font-normal text-slate-500 not-italic uppercase tracking-widest ml-1">RPM</span></p>
                            <p className="text-3xl font-black text-white italic">{currentJson.sensor_data.torque} <span className="text-sm font-normal text-slate-500 not-italic uppercase tracking-widest ml-1">Nm</span></p>
                        </div>
                        <p className="text-[10px] text-slate-500 mt-4 uppercase font-bold tracking-tighter">Power: {Math.round(powerInWatts(currentJson.sensor_data))} W</p>
                    </div>

                    {/* Tool Wear Status */}
                    <div className="p-8 rounded-[2.5rem] border border-white/5 bg-[#0d0d0f]">
                        <div className="flex justify-between items-start mb-6">
                            <span className="text-[10px] font-black uppercase tracking-widest text-slate-500 font-bold">Tool Degradation</span>
                            <Activity className="text-indigo-500" />
                        </div>
                        <div className="flex items-end gap-2">
                            <p className="text-4xl font-black text-white italic">{currentJson.sensor_data.tool_wear}</p>
                            <p className="text-xs font-bold text-slate-500 uppercase mb-1 font-bold">min worn</p>
                        </div>
                        <div className="w-full bg-white/5 h-2 rounded-full mt-6 overflow-hidden">
                            <div
                                className={`h-full transition-all duration-700 ${currentJson.sensor_data.tool_wear > 180 ? 'bg-rose-500 shadow-[0_0_10px_rgba(244,63,94,0.5)]' : 'bg-indigo-500 shadow-[0_0_10px_rgba(99,102,241,0.3)]'}`}
                                style={{ width: `${(currentJson.sensor_data.tool_wear / 250) * 100}%` }}
                            />
                        </div>
                    </div>
                </div>

                <div className="flex gap-3">
                    {['overview', 'telemetry', 'drift'].map((tab) => (
                        <button key={tab} onClick={() => openTab(tab)} className={`px-8 py-3 rounded-2xl text-[10px] font-black uppercase tracking-[0.2em] transition-all border ${activeTab === tab ? 'bg-white text-black border-white shadow-xl shadow-white/10' : 'bg-transparent text-slate-500 border-white/10 hover:border-white/20'}`}>
                            {tab}
                        </button>
                    ))}
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                    <div className="lg:col-span-2 p-10 rounded-[3rem] border border-white/5 bg-[#0d0d0f]">
                        {activeTab === 'overview' && (
                            <>
                                <div className="flex justify-between items-end mb-12">
                                    <div>
                                        <h3 className="text-2xl font-black text-white uppercase italic tracking-tighter">Health Pulse</h3>
                                        <p className="text-xs text-slate-500 font-bold uppercase tracking-widest mt-1">Continuous Risk Profile</p>
                                    </div>
                                    <div className="flex items-center gap-6">
                                        <div className="flex items-center gap-2"><div className="w-3 h-3 rounded-full bg-blue-500" /><span className="text-[10px] font-black uppercase tracking-widest text-slate-400">Stable</span></div>
                                        <div className="flex items-center gap-2"><div className="w-3 h-3 rounded-full bg-rose-500 animate-pulse" /><span className="text-[10px] font-black uppercase tracking-widest text-slate-400">Risk Flag</span></div>
                                    </div>
                                </div>
                                <div className="h-[450px]">
                                    <ResponsiveContainer width="100%" height="100%">
                                        <AreaChart data={history}>
                                            <defs>
                                                <linearGradient id="pulseGradient" x1="0" y1="0" x2="0" y2="1">
                                                    <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.2} />
                                                    <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                                                </linearGradient>
                                            </defs>
                                            <CartesianGrid strokeDasharray="3 3" stroke="#ffffff03" vertical={false} />
                                            <XAxis dataKey="timestamp" hide />
                                            <YAxis domain={[0, 100]} hide />
                                            <Tooltip contentStyle={{ backgroundColor: '#0d0d0f', border: '1px solid #ffffff10', borderRadius: '20px' }} />
                                            <Area type="step" dataKey={(d) => d.result ? (1 - d.result.failure_probability) * 100 : null} name="Health %" stroke="#3b82f6" strokeWidth={4} fill="url(#pulseGradient)" />
                                        </AreaChart>
                                    </ResponsiveContainer>
                                </div>
                            </>
                        )}

                        {activeTab === 'telemetry' && (
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-10 h-full">
                                <div className="space-y-6">
                                    <h4 className="text-xs font-black uppercase tracking-widest text-slate-500 flex items-center gap-2 font-bold"><Thermometer className="w-4 h-4 text-orange-500" /> Thermal Trend [K]</h4>
                                    <div className="h-[300px]">
                                        <ResponsiveContainer width="100%" height="100%">
                                            <LineChart data={history}>
                                                <CartesianGrid strokeDasharray="3 3" stroke="#ffffff03" vertical={false} />
                                                <Tooltip contentStyle={{ backgroundColor: '#0d0d0f', border: 'none' }} />
                                                <Line type="monotone" dataKey="sensor_data.air_temp" name="Air" stroke="#f97316" strokeWidth={3} dot={false} />
                                                <Line type="monotone" dataKey="sensor_data.process_temp" name="Process" stroke="#ef4444" strokeWidth={3} dot={false} />
                                            </LineChart>
                                        </ResponsiveContainer>
                                    </div>
                                </div>
                                <div className="space-y-6">
                                    <h4 className="text-xs font-black uppercase tracking-widest text-slate-500 flex items-center gap-2 font-bold"><Cpu className="w-4 h-4 text-indigo-500" /> Dynamics Profile</h4>
                                    <div className="h-[300px]">
                                        <ResponsiveContainer width="100%" height="100%">
                                            <LineChart data={history}>
                                                <CartesianGrid strokeDasharray="3 3" stroke="#ffffff03" vertical={false} />
                                                <Tooltip contentStyle={{ backgroundColor: '#0d0d0f', border: 'none' }} />
                                                <Line type="monotone" dataKey="sensor_data.rpm" name="RPM" stroke="#6366f1" strokeWidth={3} dot={false} />
                                                <Line type="monotone" dataKey="sensor_data.torque" name="Torque" stroke="#a855f7" strokeWidth={3} dot={false} />
                                            </LineChart>
                                        </ResponsiveContainer>
                                    </div>
                                </div>
                            </div>
                        )}

                        {activeTab === 'drift' && (
                            <div className="space-y-10">
                                <div className="flex justify-between items-start">
                                    <div>
                                        <h3 className="text-2xl font-black text-white uppercase italic tracking-tighter">Drift Engine</h3>
                                        <p className="text-xs text-slate-500 font-bold uppercase tracking-widest mt-1">Readings the service received recently, compared with its training data</p>
                                    </div>
                                    <button onClick={loadDrift} className="flex items-center gap-2 px-6 py-3 bg-white/5 border border-white/10 rounded-2xl text-[9px] font-black uppercase tracking-widest text-slate-400 hover:text-white transition-all">
                                        <RefreshCcw className="w-3 h-3" /> Refresh
                                    </button>
                                </div>
                                <p className="text-sm text-slate-400">The simulated machines cover a narrower range than the training data, so drift alerts are expected here.</p>
                                <div className="space-y-4">
                                    {!drift?.report && (
                                        <p className="text-sm text-slate-400">
                                            {drift?.status === 'insufficient_data'
                                                ? `The test needs 50 readings. The service has ${drift.current_samples} so far.`
                                                : 'No drift report came back from the prediction service.'}
                                        </p>
                                    )}
                                    {Object.entries(drift?.report ?? {}).map(([feature, { p_value: pValue }]) => (
                                        <div key={feature} className="p-6 rounded-[1.5rem] bg-white/[0.02] border border-white/5 flex items-center justify-between group hover:border-white/20 transition-all">
                                            <p className="text-sm font-bold text-slate-200 uppercase tracking-tight">{feature}</p>
                                            <div className="flex items-center gap-10">
                                                <div className="text-right">
                                                    <p className={`text-xl font-mono ${pValue < config.driftThreshold ? 'text-rose-500 font-black' : 'text-slate-400'}`}>{pValue < 0.0001 ? '< 0.0001' : pValue.toFixed(4)}</p>
                                                    <p className={`text-[8px] font-black uppercase tracking-widest ${pValue < config.driftThreshold ? 'text-rose-600' : 'text-emerald-500'}`}>{pValue < config.driftThreshold ? 'DRIFT ALERT' : 'MODEL STABLE'}</p>
                                                </div>
                                                <ChevronRight className="w-5 h-5 text-slate-800 group-hover:text-slate-500 transition-colors" />
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>

                    <div className="p-10 rounded-[3rem] border border-white/5 bg-[#0d0d0f] flex flex-col">
                        <h3 className="text-xl font-black text-white uppercase italic tracking-tighter mb-8 flex items-center gap-3">
                            <BarChart3 className="text-blue-500 w-5 h-5" />
                            Weight Logic
                        </h3>
                        <div className="flex-1 min-h-[400px]">
                            <ResponsiveContainer width="100%" height="100%">
                                <BarChart data={featureImportance} layout="vertical" margin={{ left: 10 }}>
                                    <XAxis type="number" hide />
                                    <YAxis dataKey="feature" type="category" axisLine={false} tickLine={false} tick={{ fill: '#475569', fontSize: 9, fontWeight: 'bold' }} width={100} />
                                    <Bar dataKey="importance" radius={[0, 8, 8, 0]}>
                                        {featureImportance.map((_, i) => (
                                            <Cell key={i} fill={i === 0 ? '#ffffff' : '#1e293b'} />
                                        ))}
                                    </Bar>
                                </BarChart>
                            </ResponsiveContainer>
                        </div>
                        <div className="mt-8 p-6 rounded-3xl bg-blue-500/5 border border-blue-500/10">
                            <h5 className="text-[10px] font-black text-blue-400 uppercase tracking-widest mb-2 font-bold">Across all predictions</h5>
                            <p className="text-sm text-slate-400 leading-relaxed font-medium">
                                {featureImportance.length > 0
                                    ? <>The Random Forest relies most on <span className="text-white font-bold">{featureImportance[0].feature}</span>.</>
                                    : 'The weights have not arrived from the prediction service.'}
                            </p>
                        </div>
                    </div>
                </div>
            </main>

            <footer className="max-w-[1600px] mx-auto px-8 py-12 border-t border-white/5 flex flex-col md:flex-row justify-between items-center gap-6">
                <div className="flex items-center gap-3 opacity-50">
                    <Database className="w-4 h-4" />
                    <p className="text-[9px] font-black uppercase tracking-[0.3em]">SteelPulse • Simulated machines</p>
                </div>
                <div className="flex gap-10">
                    <button onClick={handleExport} className="text-[9px] font-black uppercase tracking-widest text-slate-500 hover:text-white transition-colors font-bold flex items-center gap-2">
                        <Download className="w-3 h-3" /> Export Logs
                    </button>
                    <button onClick={() => setIsInfoOpen(true)} className="text-[9px] font-black uppercase tracking-widest text-slate-500 hover:text-white transition-colors font-bold flex items-center gap-2">
                        <Info className="w-3 h-3" /> System Info
                    </button>
                </div>
            </footer>
        </div>
    );
};

export default Dashboard;
