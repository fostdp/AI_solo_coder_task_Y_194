function erf(x) {
  const a1 =  0.254829592;
  const a2 = -0.284496736;
  const a3 =  1.421413741;
  const a4 = -1.453152027;
  const a5 =  1.061405429;
  const p  =  0.3275911;
  const sign = x >= 0 ? 1 : -1;
  x = Math.abs(x);
  const t = 1.0 / (1.0 + p * x);
  const y = 1.0 - (((((a5 * t + a4) * t) + a3) * t + a2) * t + a1) * t * Math.exp(-x * x);
  return sign * y;
}

class FlowFactorModel {
  constructor(pattern) {
    this.gamma = pattern === 'transverse' ? 0.5 :
                 pattern === 'longitudinal' ? 2.0 : 1.0;
  }

  calculate(h, sigma) {
    const lambda = h / sigma;
    let phi_x, phi_y, phi_s;

    if (lambda < 0.5) {
      phi_x = 0.1;
      phi_y = 0.1;
      phi_s = 0.08;
    } else if (lambda < 3) {
      phi_x = 1 - 0.9 * Math.exp(-0.56 * lambda);
      phi_y = 1 - 0.9 * Math.exp(-0.56 * lambda / this.gamma);
      phi_s = 0.06 * (1 - Math.exp(-0.5 * lambda));
    } else if (lambda < 10) {
      phi_x = 1 + 0.6 / Math.pow(lambda, 1.5);
      phi_y = 1 + 0.6 / Math.pow(lambda * this.gamma, 1.5);
      phi_s = Math.exp(-0.5 * lambda);
    } else {
      phi_x = 1;
      phi_y = 1;
      phi_s = 0;
    }

    return { phi_x, phi_y, phi_s, lambda };
  }

  effectiveViscosity(eta0, lambda) {
    const pi_lambda = 0.5 * (1 + erf(lambda / Math.sqrt(2)));
    const viscosity_correction = 1.0 + (2.0 * Math.exp(-2.0 * lambda)) * (1 - pi_lambda);
    return eta0 * viscosity_correction;
  }
}

class AsperityContactModel {
  constructor(E, nu, eta_s, beta, sigma) {
    this.E_prime = E / (1 - nu * nu);
    this.eta_s = eta_s;
    this.beta = beta;
    this.sigma = sigma;
  }

  calculate(h) {
    const lambda = h / this.sigma;

    if (lambda > 5) {
      return { contact_pressure: 0, contact_area_ratio: 0, contact_load_density: 0, lambda };
    }

    const d = Math.max(4 * this.sigma - h, 0);
    const z_star = d / this.sigma;

    if (z_star <= 0) {
      return { contact_pressure: 0, contact_area_ratio: 0, contact_load_density: 0, lambda };
    }

    const F1 = 0.5 * Math.sqrt(Math.PI) * Math.exp(-z_star * z_star / 2) *
                erf(z_star / Math.sqrt(2));
    const F2 = (Math.sqrt(Math.PI) / 4) * erf(z_star / Math.sqrt(2));

    const d_power = Math.pow(Math.max(d, 1e-15), 2.5);

    const contact_load_density = (8 * Math.sqrt(2) / 15) * this.eta_s * this.beta *
                                  this.E_prime * Math.sqrt(this.sigma / this.beta) * d_power * F1;

    const contact_area_ratio = Math.PI * this.eta_s * this.beta * this.beta * this.sigma * F2;

    return {
      contact_pressure: isFinite(contact_load_density) ? Math.max(contact_load_density, 0) : 0,
      contact_area_ratio: isFinite(contact_area_ratio) ? Math.min(contact_area_ratio, 1) : 0,
      contact_load_density: isFinite(contact_load_density) ? contact_load_density : 0,
      lambda
    };
  }

  boundaryFriction(contact_area_ratio, mu_boundary) {
    return mu_boundary * contact_area_ratio;
  }
}

class ElasticDeformationModel {
  constructor(E, nu, R, L) {
    this.E_star = E / (1 - nu * nu);
    this.R = R;
    this.L = L;
  }

  pointDeformation(pressure, theta) {
    const influence = (4 / (Math.PI * this.E_star)) * Math.sqrt(this.R * this.L);
    return influence * pressure;
  }

  surfaceDeformation(pressures, numPoints) {
    const deformations = new Array(numPoints).fill(0);
    const dTheta = (2 * Math.PI) / numPoints;

    for (let i = 0; i < numPoints; i++) {
      for (let j = 0; j < numPoints; j++) {
        const angularDist = Math.abs(i - j) * dTheta;
        const kernel = 1.0 / Math.sqrt(Math.max(angularDist, dTheta * 0.5));
        const coeff = (2 / (Math.PI * this.E_star)) * Math.sqrt(this.R * this.L) * dTheta * 0.01;
        deformations[i] += coeff * pressures[j] * kernel;
      }
    }

    const maxDef = Math.max(...deformations.map(d => Math.abs(d)));
    if (maxDef > this.R * 0.01) {
      const scale = (this.R * 0.01) / maxDef;
      deformations.forEach((d, i) => { deformations[i] = d * scale; });
    }

    return deformations;
  }
}

class ReynoldsSolver {
  constructor(params, flowFactorModel) {
    this.R = params.radius;
    this.L = params.length;
    this.c = params.clearance;
    this.U = (params.speed * 2 * Math.PI / 60) * params.radius;
    this.eta0 = params.viscosity;
    this.flowFactorModel = flowFactorModel;
    this.sigma = Math.sqrt(
      Math.pow(params.roughness_journal || 0.5e-6, 2) +
      Math.pow(params.roughness_bearing || 0.8e-6, 2)
    );
  }

  solve(epsilon, phi, numPoints, deformations) {
    const dTheta = (2 * Math.PI) / numPoints;
    const pressures = [];
    let maxHydroP = 0;

    for (let i = 0; i < numPoints; i++) {
      const theta = i * dTheta;
      const h_nominal = this.c * (1 + epsilon * Math.cos(theta - phi));
      const h_elastic = deformations ? (h_nominal - deformations[i]) : h_nominal;
      const h = Math.max(h_elastic, this.c * 0.005);

      const flowFactors = this.flowFactorModel.calculate(h, this.sigma);
      const eta_eff = this.flowFactorModel.effectiveViscosity(this.eta0, flowFactors.lambda);

      let p_hydro = 0;
      const x = theta - phi;

      if (h > this.c * 0.01) {
        const baseP = (6 * eta_eff * this.U * this.R) / (this.c * this.c);
        const hRatio = h / this.c;

        const reynoldsTerm = (1 / flowFactors.phi_x) *
                             Math.pow(1 - hRatio, 1.5) *
                             Math.cos(x) *
                             (1 - Math.pow(Math.cos(theta) / (this.L / (2 * this.R)), 2));

        p_hydro = baseP * reynoldsTerm * epsilon * 1.5;
        p_hydro = Math.max(0, p_hydro);
      }

      if (p_hydro > maxHydroP) maxHydroP = p_hydro;

      pressures.push({
        theta,
        hydrodynamic_pressure: p_hydro,
        h_nominal,
        h,
        lambda: flowFactors.lambda,
        phi_x: flowFactors.phi_x,
        phi_y: flowFactors.phi_y,
        phi_s: flowFactors.phi_s,
        eta_eff
      });
    }

    return { pressures, maxHydroP };
  }
}

class OrbitTracker {
  constructor(maxPoints) {
    this.maxPoints = maxPoints || 200;
    this.history = [];
  }

  addPoint(x, y) {
    this.history.push({ x, y, t: Date.now() });
    if (this.history.length > this.maxPoints) {
      this.history.shift();
    }
  }

  getHistory() {
    return [...this.history];
  }

  clear() {
    this.history = [];
  }
}

class MixedLubricationSolver {
  constructor(params) {
    this.params = {
      radius: params.radius || 0.05,
      length: params.length || 0.1,
      clearance: params.clearance || 0.0001,
      viscosity: params.viscosity || 0.05,
      speed: params.speed || 1000,
      load: params.load || 10000,
      elasticModulus: params.elasticModulus || 210e9,
      poissonRatio: params.poissonRatio || 0.3,
      roughness_journal: params.roughness_journal || 0.5e-6,
      roughness_bearing: params.roughness_bearing || 0.8e-6,
      roughness_pattern: params.roughness_pattern || 'isotropic',
      numPoints: 180,
      maxIterations: 5,
      convergenceThreshold: 0.01
    };

    this.sigma = Math.sqrt(
      Math.pow(this.params.roughness_journal, 2) +
      Math.pow(this.params.roughness_bearing, 2)
    );

    this.flowFactorModel = new FlowFactorModel(this.params.roughness_pattern);

    this.asperityContact = new AsperityContactModel(
      this.params.elasticModulus,
      this.params.poissonRatio,
      2e14,
      20e-6,
      this.sigma
    );

    this.elasticModel = new ElasticDeformationModel(
      this.params.elasticModulus,
      this.params.poissonRatio,
      this.params.radius,
      this.params.length
    );

    this.reynoldsSolver = new ReynoldsSolver(this.params, this.flowFactorModel);
    this.orbitTracker = new OrbitTracker(200);

    this.results = null;
  }

  calculateSommerfeldNumber() {
    const N = this.params.speed / 60;
    const p = this.params.load / (2 * this.params.radius * this.params.length);
    const c_r = this.params.clearance / this.params.radius;
    return (this.params.viscosity * N / p) * Math.pow(1 / c_r, 2);
  }

  solveEccentricity() {
    const S = this.calculateSommerfeldNumber();
    const L_D = this.params.length / (2 * this.params.radius);
    const roughness_factor = this.sigma / this.params.clearance;

    let epsilon;
    if (S > 0.5) {
      epsilon = 1 - Math.exp(-3 / Math.sqrt(S * (L_D + 0.5)));
    } else if (S > 0.1) {
      epsilon = 0.85 + 0.1 * (0.5 - S) / 0.4;
    } else if (S > 0.01) {
      epsilon = 0.95 + 0.04 * (0.1 - S) / 0.09;
    } else {
      epsilon = 0.99 - 0.5 * S;
    }

    const roughness_correction = 0.05 * Math.log(1 + 50 * roughness_factor);
    epsilon = Math.min(epsilon + roughness_correction, 0.995);

    return Math.min(Math.max(epsilon, 0.1), 0.995);
  }

  solveAttitudeAngle(epsilon) {
    const L_D = this.params.length / (2 * this.params.radius);
    const roughness_factor = this.sigma / this.params.clearance;

    let phi = Math.PI / 2 - (Math.PI / 4) * (1 - epsilon) * (L_D / (L_D + 1));

    if (epsilon > 0.8) {
      phi -= 0.1 * (epsilon - 0.8) * roughness_factor * 50;
    }

    return phi;
  }

  solve() {
    const N = this.params.numPoints;
    const epsilon = this.solveEccentricity();
    const phi = this.solveAttitudeAngle(epsilon);

    let deformations = new Array(N).fill(0);
    let converged = false;
    let iteration = 0;

    let reynoldsResult = this.reynoldsSolver.solve(epsilon, phi, N, null);

    for (iteration = 0; iteration < this.params.maxIterations; iteration++) {
      const newDeformations = this.elasticModel.surfaceDeformation(
        reynoldsResult.pressures.map(p => p.hydrodynamic_pressure), N
      );

      let maxChange = 0;
      for (let i = 0; i < N; i++) {
        const change = Math.abs(newDeformations[i] - deformations[i]);
        if (change > maxChange) maxChange = change;
      }

      deformations = newDeformations;

      if (maxChange < this.params.convergenceThreshold * this.params.clearance) {
        converged = true;
        break;
      }

      reynoldsResult = this.reynoldsSolver.solve(epsilon, phi, N, deformations);
    }

    const contactResults = [];
    let maxContactPressure = 0;
    let totalContactLoad = 0;
    let avgContactAreaRatio = 0;

    for (let i = 0; i < N; i++) {
      const contact = this.asperityContact.calculate(reynoldsResult.pressures[i].h);
      contactResults.push(contact);

      if (contact.contact_pressure > maxContactPressure) {
        maxContactPressure = contact.contact_pressure;
      }
      totalContactLoad += contact.contact_load_density * (2 * Math.PI / N) * this.params.radius * this.params.length;
      avgContactAreaRatio += contact.contact_area_ratio;
    }
    avgContactAreaRatio /= N;

    const dTheta = (2 * Math.PI) / N;
    const fullPressureDistribution = reynoldsResult.pressures.map((p, i) => {
      const contact = contactResults[i];
      const totalPressure = p.hydrodynamic_pressure + contact.contact_pressure;

      return {
        theta: p.theta,
        pressure: totalPressure,
        hydrodynamic_pressure: p.hydrodynamic_pressure,
        contact_pressure: contact.contact_pressure,
        filmThickness: p.h,
        h_nominal: p.h_nominal,
        elastic_deformation: p.h_nominal - p.h,
        contact_ratio: contact.contact_area_ratio,
        lambda: p.lambda,
        phi_x: p.phi_x,
        phi_y: p.phi_y,
        eta_eff: p.eta_eff
      };
    });

    const maxTotalP = Math.max(...fullPressureDistribution.map(p => isFinite(p.pressure) ? p.pressure : 0));
    if (isFinite(maxTotalP) && maxTotalP > 0) {
      const loadIntegral = fullPressureDistribution.reduce((sum, p) => {
        const integrand = p.pressure * Math.cos(p.theta - phi) * this.params.radius * this.params.length * dTheta;
        return sum + (isFinite(integrand) ? integrand : 0);
      }, 0);

      if (isFinite(loadIntegral) && loadIntegral > 0) {
        const scaleFactor = this.params.load / loadIntegral;
        if (isFinite(scaleFactor) && scaleFactor > 0) {
          fullPressureDistribution.forEach(p => {
            p.pressure = Math.max(0, p.pressure * scaleFactor);
            p.hydrodynamic_pressure = Math.max(0, p.hydrodynamic_pressure * scaleFactor);
            p.contact_pressure = Math.max(0, p.contact_pressure * scaleFactor);
          });
        }
      }
    }

    const finalMaxP = Math.max(...fullPressureDistribution.map(p => isFinite(p.pressure) ? p.pressure : 0));
    const minFilm = Math.min(...fullPressureDistribution.map(p => isFinite(p.filmThickness) ? p.filmThickness : Infinity));

    const orbitX = epsilon * this.params.clearance * Math.cos(phi);
    const orbitY = epsilon * this.params.clearance * Math.sin(phi);
    this.orbitTracker.addPoint(orbitX, orbitY);

    const lambdaRatio = minFilm / this.sigma;

    const frictionCoefficient = this._calculateFriction(
      fullPressureDistribution, avgContactAreaRatio, totalContactLoad, lambdaRatio
    );

    const powerLoss = frictionCoefficient * this.params.load *
                      ((this.params.speed * 2 * Math.PI / 60) * this.params.radius);
    const temperatureRise = powerLoss / (870 * 2000 * 0.001);

    this.results = {
      minFilmThickness: Math.max(minFilm, 1e-9),
      maxPressure: Math.max(finalMaxP, 0.01),
      eccentricity: epsilon,
      attitudeAngle: phi,
      sommerfeldNumber: this.calculateSommerfeldNumber(),
      frictionCoefficient,
      temperatureRise,
      pressureDistribution: fullPressureDistribution,
      orbitX,
      orbitY,
      orbitHistory: this.orbitTracker.getHistory(),
      contactPressure: isFinite(maxContactPressure) ? maxContactPressure : 0,
      contactRatio: isFinite(avgContactAreaRatio) ? avgContactAreaRatio : 0,
      contactLoad: isFinite(totalContactLoad) ? totalContactLoad : 0,
      combinedRoughness: this.sigma,
      lambdaRatio: isFinite(lambdaRatio) ? lambdaRatio : 0,
      converged,
      iterations: iteration + 1,
      lubricationRegime: this._classifyRegime(lambdaRatio)
    };

    return this.results;
  }

  _calculateFriction(pressures, contactAreaRatio, contactLoad, lambdaRatio) {
    const S = this.calculateSommerfeldNumber();
    const c_r = this.params.clearance / this.params.radius;

    let f_hydro = 2 * Math.PI * c_r * (0.15 + 0.3 / Math.sqrt(Math.max(S, 1e-6)));

    if (lambdaRatio < 3) {
      f_hydro *= (1 + 0.3 * (3 - lambdaRatio));
    }

    let f_contact = 0;
    if (contactAreaRatio > 0) {
      const mu_boundary = 0.15;
      f_contact = mu_boundary * contactAreaRatio;
    }

    return Math.min(f_hydro + f_contact, 0.2);
  }

  _classifyRegime(lambdaRatio) {
    if (lambdaRatio > 3) return 'full_film';
    if (lambdaRatio > 1) return 'mixed';
    return 'boundary';
  }
}

function simulateLubrication(params) {
  const solver = new MixedLubricationSolver(params);
  return solver.solve();
}

module.exports = {
  MixedLubricationSolver,
  FlowFactorModel,
  AsperityContactModel,
  ElasticDeformationModel,
  ReynoldsSolver,
  OrbitTracker,
  simulateLubrication
};
