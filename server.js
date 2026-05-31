const express = require('express');
const cors = require('cors');
const path = require('path');
const { initDatabase, saveOperatingCondition, saveLubricationSnapshot, getOperatingHistory, getSnapshotById } = require('./db/database');
const { simulateLubrication } = require('./engine/lubrication');
const { FaultDiagnostics, RemainingLifePredictor, VibrationAnalyzer } = require('./engine/diagnostics');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

app.post('/api/simulate', (req, res) => {
  try {
    const params = req.body;
    const results = simulateLubrication(params);
    res.json(results);
  } catch (error) {
    console.error('Simulation error:', error);
    res.status(500).json({ error: 'Simulation failed' });
  }
});

app.post('/api/conditions', (req, res) => {
  try {
    const params = req.body;
    const conditionId = saveOperatingCondition(params);
    
    const results = simulateLubrication(params);
    
    saveLubricationSnapshot({
      condition_id: conditionId,
      min_film_thickness: results.minFilmThickness,
      max_pressure: results.maxPressure,
      friction_coefficient: results.frictionCoefficient,
      temperature_rise: results.temperatureRise,
      pressure_distribution: results.pressureDistribution,
      orbit_x: results.orbitX,
      orbit_y: results.orbitY,
      orbit_history: results.orbitHistory,
      contact_pressure: results.contactPressure,
      contact_ratio: results.contactRatio,
      eccentricity: results.eccentricity,
      attitude_angle: results.attitudeAngle,
      combined_roughness: results.combinedRoughness,
      lambda_ratio: results.lambdaRatio,
      lubrication_regime: results.lubricationRegime,
      converged: results.converged,
      iterations: results.iterations
    });
    
    res.json({
      conditionId,
      ...results
    });
  } catch (error) {
    console.error('Save condition error:', error);
    res.status(500).json({ error: 'Failed to save condition' });
  }
});

app.get('/api/history', (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 50;
    const history = getOperatingHistory(limit);
    res.json(history);
  } catch (error) {
    console.error('Get history error:', error);
    res.status(500).json({ error: 'Failed to get history' });
  }
});

app.get('/api/snapshot/:id', (req, res) => {
  try {
    const id = parseInt(req.params.id);
    const snapshot = getSnapshotById(id);
    if (snapshot) {
      res.json(snapshot);
    } else {
      res.status(404).json({ error: 'Snapshot not found' });
    }
  } catch (error) {
    console.error('Get snapshot error:', error);
    res.status(500).json({ error: 'Failed to get snapshot' });
  }
});

const faultDiagnostics = new FaultDiagnostics();
const lifePredictor = new RemainingLifePredictor();
const vibrationAnalyzer = new VibrationAnalyzer();

app.post('/api/diagnose', (req, res) => {
  try {
    const { simulationResults, orbitHistory, params } = req.body;
    const diagnostics = faultDiagnostics.diagnose(simulationResults, orbitHistory, params);
    res.json(diagnostics);
  } catch (error) {
    console.error('Diagnostics error:', error);
    res.status(500).json({ error: 'Diagnostics failed' });
  }
});

app.post('/api/predict-life', (req, res) => {
  try {
    const { simulationResults, diagnostics, operatingHours } = req.body;
    const prediction = lifePredictor.predict(
      simulationResults,
      diagnostics || { healthIndex: 100 },
      operatingHours || 0
    );
    prediction.formattedLife = lifePredictor.formatLifeHours(prediction.remainingLifeHours);
    prediction.formattedOptimistic = lifePredictor.formatLifeHours(prediction.lifeEstimate.optimistic);
    prediction.formattedPessimistic = lifePredictor.formatLifeHours(prediction.lifeEstimate.pessimistic);
    res.json(prediction);
  } catch (error) {
    console.error('Life prediction error:', error);
    res.status(500).json({ error: 'Life prediction failed' });
  }
});

app.post('/api/spectrum', (req, res) => {
  try {
    const { orbitHistory, speed, faults } = req.body;
    const vibration = vibrationAnalyzer.generateSyntheticVibration(
      orbitHistory || [],
      speed || 1000,
      faults || []
    );
    const fftResult = vibrationAnalyzer.computeFFT(vibration);
    const spectralFeatures = vibrationAnalyzer.extractSpectralFeatures(
      fftResult.frequencies,
      fftResult.magnitude,
      speed || 1000
    );
    const detectedFaults = vibrationAnalyzer.classifyFaults(spectralFeatures);

    res.json({
      vibration: vibration.slice(0, 500),
      frequencies: fftResult.frequencies,
      magnitude: fftResult.magnitude,
      spectralFeatures,
      detectedFaults
    });
  } catch (error) {
    console.error('Spectrum analysis error:', error);
    res.status(500).json({ error: 'Spectrum analysis failed' });
  }
});

app.post('/api/full-analysis', async (req, res) => {
  try {
    const params = req.body;
    const simulationResults = simulateLubrication(params);
    const orbitHistory = simulationResults.orbitHistory || [];

    const diagnostics = faultDiagnostics.diagnose(simulationResults, orbitHistory, params);

    const lifePrediction = lifePredictor.predict(
      simulationResults,
      diagnostics,
      params.operatingHours || 0
    );
    lifePrediction.formattedLife = lifePredictor.formatLifeHours(lifePrediction.remainingLifeHours);

    const vibration = vibrationAnalyzer.generateSyntheticVibration(
      orbitHistory,
      params.speed,
      diagnostics.failures.map(f => f.code)
    );
    const fftResult = vibrationAnalyzer.computeFFT(vibration);
    const spectralFeatures = vibrationAnalyzer.extractSpectralFeatures(
      fftResult.frequencies,
      fftResult.magnitude,
      params.speed
    );
    const detectedFaults = vibrationAnalyzer.classifyFaults(spectralFeatures);

    res.json({
      simulation: simulationResults,
      diagnostics,
      lifePrediction,
      spectrum: {
        vibration: vibration.slice(0, 500),
        frequencies: fftResult.frequencies,
        magnitude: fftResult.magnitude,
        spectralFeatures,
        detectedFaults
      }
    });
  } catch (error) {
    console.error('Full analysis error:', error);
    res.status(500).json({ error: 'Full analysis failed' });
  }
});

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

async function startServer() {
  await initDatabase();
  app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
