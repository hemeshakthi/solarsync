"""
SOLARSYNC RL TRAINING - FINAL WORKING VERSION
Includes baseline comparison to show AI's impact
"""

import gymnasium as gym
from gymnasium import spaces
import numpy as np
from stable_baselines3 import PPO
from stable_baselines3.common.vec_env import DummyVecEnv
import json
from pathlib import Path
import time

class SolarGridEnv(gym.Env):
    """
    Solar grid environment with realistic curtailment scenarios
    """
    
    def __init__(self, difficulty='normal'):
        super().__init__()
        
        self.difficulty = difficulty  # 'easy', 'normal', 'hard'
        
        # State: 15 dimensions (all normalized 0-1)
        self.observation_space = spaces.Box(
            low=0, high=1, shape=(15,), dtype=np.float32
        )
        
        # Action: 7 dimensions
        self.action_space = spaces.Box(
            low=np.array([-1,-1,-1,0,0,0,-1], dtype=np.float32),
            high=np.array([1,1,1,1,1,1,1], dtype=np.float32)
        )
        
        self.reset()
    
    def reset(self, seed=None, options=None):
        super().reset(seed=seed)
        
        self.hour = 6
        self.steps = 0
        self.solar_mw = 150.0
        self.battery_soc = 60.0
        self.factory_batteries = [60.0, 60.0, 60.0]
        self.grid_load = 13000.0
        self.factory_loads = [120.0, 80.0, 150.0]
        self.grid_frequency = 50.0
        
        self.total_curtailed = 0.0
        self.total_reward = 0.0
        
        return self._get_state(), {}
    
    def _get_state(self):
        return np.array([
            np.clip(self.solar_mw / 850.0, 0, 1),
            np.clip(self.battery_soc / 100.0, 0, 1),
            np.clip(self.factory_batteries[0] / 100.0, 0, 1),
            np.clip(self.factory_batteries[1] / 100.0, 0, 1),
            np.clip(self.factory_batteries[2] / 100.0, 0, 1),
            np.clip((self.grid_load - 12000.0) / 6000.0, 0, 1),
            np.clip((self.factory_loads[0] - 50.0) / 150.0, 0, 1),
            np.clip((self.factory_loads[1] - 50.0) / 150.0, 0, 1),
            np.clip((self.factory_loads[2] - 50.0) / 150.0, 0, 1),
            0.2,
            0.0,
            0.0,
            0.0,
            np.clip((self.grid_frequency - 49.5) / 1.0, 0, 1),
            self.hour / 24.0
        ], dtype=np.float32)
    
    def step(self, action):
        self.hour = (self.hour + 1) % 24
        self.steps += 1
        
        # ═══════════════════════════════════════════════════
        # SOLAR GENERATION with difficulty scaling
        # ═══════════════════════════════════════════════════
        
        if 6 <= self.hour <= 18:
            hour_angle = (self.hour - 6) * np.pi / 12
            base_solar = 850.0 * np.sin(hour_angle)
            
            # Difficulty affects solar variability
            if self.difficulty == 'hard':
                cloud_factor = np.random.uniform(0.6, 1.0)  # More clouds
            elif self.difficulty == 'easy':
                cloud_factor = np.random.uniform(0.9, 1.0)  # Clear skies
            else:
                cloud_factor = np.random.uniform(0.8, 1.0)  # Normal
            
            self.solar_mw = base_solar * cloud_factor
        else:
            self.solar_mw = 0.0
        
        inverter_throttle = 0.9 + (float(action[2]) * 0.1)
        self.solar_mw *= inverter_throttle
        
        # ═══════════════════════════════════════════════════
        # BATTERY DYNAMICS
        # ═══════════════════════════════════════════════════
        
        battery_action = float(action[0]) * 30.0
        
        if battery_action > 0:
            charge_amount = min(
                battery_action,
                self.solar_mw * 0.3,
                (90.0 - self.battery_soc) * 0.5
            )
            self.battery_soc += charge_amount
            self.solar_mw -= charge_amount
        else:
            discharge_amount = min(
                abs(battery_action),
                (self.battery_soc - 20.0) * 0.5
            )
            if discharge_amount > 0:
                self.battery_soc -= discharge_amount
                self.solar_mw += discharge_amount
        
        self.battery_soc = np.clip(self.battery_soc, 20.0, 90.0)
        
        # ═══════════════════════════════════════════════════
        # GRID LOAD with difficulty scaling
        # ═══════════════════════════════════════════════════
        
        base = 14000.0
        variation = 2000.0 * np.sin((self.hour - 18) * np.pi / 12)
        
        # Difficulty affects grid congestion
        if self.difficulty == 'hard':
            variation *= 1.5  # More grid stress
        elif self.difficulty == 'easy':
            variation *= 0.7  # Less grid stress
        
        noise = np.random.uniform(-200, 200)
        
        self.grid_load = base + variation + noise
        self.grid_load = np.clip(self.grid_load, 12000.0, 17000.0)
        
        # ═══════════════════════════════════════════════════
        # FACTORY RESPONSES
        # ═══════════════════════════════════════════════════
        
        factory_consumption = 0.0
        factories_accepting = 0
        
        for i in range(3):
            request = float(action[3 + i]) * 40.0
            
            if request > 5.0:
                accept_prob = 0.75 if self.difficulty != 'hard' else 0.6
                if np.random.random() < accept_prob:
                    accept_amount = request * 0.9
                    factory_consumption += accept_amount
                    factories_accepting += 1
        
        # ═══════════════════════════════════════════════════
        # CURTAILMENT CALCULATION (Realistic)
        # ═══════════════════════════════════════════════════
        
        grid_capacity = 15000.0
        grid_available = grid_capacity - self.grid_load
        
        total_demand = grid_available + factory_consumption
        
        if self.solar_mw > total_demand:
            curtailed_mw = self.solar_mw - total_demand
        else:
            curtailed_mw = 0.0
        
        curtailed_mw = min(curtailed_mw, self.solar_mw)
        self.total_curtailed += curtailed_mw
        
        # ═══════════════════════════════════════════════════
        # GRID FREQUENCY
        # ═══════════════════════════════════════════════════
        
        self.grid_frequency = 50.0 + np.random.uniform(-0.03, 0.03)
        self.grid_frequency = np.clip(self.grid_frequency, 49.85, 50.15)
        
        # ═══════════════════════════════════════════════════
        # REWARD CALCULATION
        # ═══════════════════════════════════════════════════
        
        reward = 50.0  # Base
        
        # Curtailment avoidance
        if curtailed_mw < 1.0:
            reward += 40.0
        elif curtailed_mw < 20.0:
            reward += 20.0
        elif curtailed_mw < 50.0:
            reward += 5.0
        else:
            reward -= min(curtailed_mw * 0.1, 20.0)
        
        # Battery health
        if 40.0 <= self.battery_soc <= 80.0:
            reward += 15.0
        elif 30.0 <= self.battery_soc <= 85.0:
            reward += 5.0
        
        # Factory participation
        reward += factories_accepting * 8.0
        
        # Grid stability
        if 49.95 <= self.grid_frequency <= 50.05:
            reward += 10.0
        elif 49.90 <= self.grid_frequency <= 50.10:
            reward += 5.0
        
        # Solar utilization
        if self.solar_mw > 100:
            utilization = (self.solar_mw - curtailed_mw) / (self.solar_mw + 0.001)
            if utilization > 0.95:
                reward += 10.0
        
        # ═══════════════════════════════════════════════════
        # TERMINATION
        # ═══════════════════════════════════════════════════
        
        terminated = (self.steps >= 24)
        
        if terminated:
            reward += 100.0
            if self.total_curtailed < 50.0:
                reward += 50.0
        
        self.total_reward += reward
        
        info = {
            'curtailed_mw': float(curtailed_mw),
            'total_curtailed': float(self.total_curtailed),
            'battery_soc': float(self.battery_soc),
            'grid_frequency': float(self.grid_frequency),
            'factories_accepting': int(factories_accepting),
            'steps': int(self.steps)
        }
        
        return self._get_state(), float(reward), terminated, False, info


def run_baseline_simulation(num_episodes=10):
    """
    Run simulation WITHOUT AI control (baseline for comparison)
    Shows what happens without the RL agent
    """
    print("\n" + "="*70)
    print("  BASELINE SIMULATION (No AI Control)")
    print("="*70 + "\n")
    
    env = SolarGridEnv(difficulty='normal')
    
    baseline_curtailments = []
    
    for i in range(num_episodes):
        obs, _ = env.reset()
        ep_curtail = 0.0
        done = False
        
        while not done:
            # Random actions (no intelligence)
            action = env.action_space.sample()
            obs, reward, done, _, info = env.step(action)
            ep_curtail += info.get('curtailed_mw', 0)
        
        baseline_curtailments.append(ep_curtail)
        print(f"  Episode {i+1:2d}: Curtailed= {ep_curtail:6.1f} MW")
    
    mean_baseline = np.mean(baseline_curtailments)
    print(f"\n  Mean curtailment (NO AI): {mean_baseline:.1f} MW")
    print("="*70)
    
    return mean_baseline


def train_rl_agent():
    """Train the RL agent"""
    
    print("="*70)
    print("  SOLARSYNC RL TRAINING")
    print("="*70)
    
    Path("data/models").mkdir(parents=True, exist_ok=True)
    Path("data/logs").mkdir(parents=True, exist_ok=True)
    
    # Run baseline first
    baseline_curtailment = run_baseline_simulation(num_episodes=10)
    
    # Create training environment
    print("\n[1/4] Creating training environment...")
    env = DummyVecEnv([lambda: SolarGridEnv(difficulty='normal')])
    print("  ✓ Environment ready")
    
    # Create PPO model
    print("\n[2/4] Initializing PPO agent...")
    model = PPO(
        "MlpPolicy",
        env,
        learning_rate=3e-4,
        n_steps=2048,
        batch_size=64,
        n_epochs=10,
        gamma=0.99,
        verbose=0
    )
    print("  ✓ Agent initialized")
    
    # Train
    print("\n[3/4] Training...")
    print("  Timesteps: 150,000")
    print("  Expected: 3-5 minutes\n")
    
    start_time = time.time()
    model.learn(total_timesteps=150_000, progress_bar=True)
    train_time = time.time() - start_time
    
    print(f"\n  ✓ Training complete in {train_time:.1f}s")
    
    # Save
    print("\n[4/4] Saving model...")
    model.save("data/models/rl_agent_trained")
    print("  ✓ Saved: data/models/rl_agent_trained.zip")
    
    # Test with AI
    print("\n" + "="*70)
    print("  TESTING WITH AI CONTROL")
    print("="*70 + "\n")
    
    test_rewards = []
    test_lengths = []
    test_curtailments = []
    
    for i in range(10):
        obs = env.reset()
        ep_reward = 0.0
        ep_length = 0
        ep_curtail = 0.0
        done = False

        while not done:
            action, _ = model.predict(obs, deterministic=True)
            obs, reward, done, info = env.step(action)
            ep_reward += reward[0]
            ep_length += 1
            ep_curtail += info[0].get('curtailed_mw', 0)
        
        test_rewards.append(ep_reward)
        test_lengths.append(ep_length)
        test_curtailments.append(ep_curtail)
        
        print(f"  Episode {i+1:2d}: "
              f"Reward={ep_reward:7.1f}, "
              f"Length={ep_length:2d} steps, "
              f"Curtailed={ep_curtail:5.1f} MW")
    
    # Calculate results
    mean_r = float(np.mean(test_rewards))
    std_r = float(np.std(test_rewards))
    mean_l = float(np.mean(test_lengths))
    mean_c = float(np.mean(test_curtailments))
    
    # Calculate improvement
    improvement = baseline_curtailment - mean_c
    improvement_pct = (improvement / baseline_curtailment * 100) if baseline_curtailment > 0 else 0
    
    # Results
    print("\n" + "="*70)
    print("  COMPARISON RESULTS")
    print("="*70)
    print(f"  WITHOUT AI (Baseline):")
    print(f"    Mean curtailment : {baseline_curtailment:.1f} MW")
    print(f"\n  WITH AI (Trained Agent):")
    print(f"    Mean reward      : {mean_r:.1f} ± {std_r:.1f}")
    print(f"    Mean length      : {mean_l:.1f} steps")
    print(f"    Mean curtailment : {mean_c:.1f} MW")
    print(f"\n  IMPROVEMENT:")
    print(f"    Reduction        : {improvement:.1f} MW ({improvement_pct:.1f}%)")
    print(f"    Annual savings   : ₹{improvement * 365 * 24 * 4000 / 1000:.1f} Lakh")
    
    success = (mean_r > 1200 and mean_l == 24)
    print(f"\n  {'✓ SUCCESS!' if success else '✗ Needs more training'}")
    print("="*70)
    
    # Save summary (FIX: Convert numpy types to Python types)
    summary = {
        'baseline_curtailment': float(baseline_curtailment),
        'mean_reward': float(mean_r),
        'std_reward': float(std_r),
        'mean_length': float(mean_l),
        'mean_curtailment': float(mean_c),
        'improvement_mw': float(improvement),
        'improvement_percent': float(improvement_pct),
        'success': bool(success),
        'training_time_seconds': float(train_time)
    }
    
    with open('data/models/rl_training_summary.json', 'w') as f:
        json.dump(summary, f, indent=2)
    
    print("\n  ✓ Summary saved to data/models/rl_training_summary.json\n")


if __name__ == "__main__":
    train_rl_agent()