Yes — this is a real inconsistency, and your diagnosis is basically correct.

### Core Issue (restated cleanly)

You are **over-specifying the inlet state**:

* You specify **mass flow**
* You specify **concentrations**
* You specify **T and P**

But for a gas, only **two of these sets are independent**. Your code currently tries to honor *all three*, which forces it to compute **two different volumetric flows**, breaking internal consistency.

---

## What’s Fundamentally Wrong

This line is the root problem conceptually:

```
ρ = Σ(C_i × MW_i)
```

That expression is **only valid if Cᵢ already corresponds to the actual T and P**.
But later you *redefine* the state using the ideal gas law, which contradicts that assumption.

So right now:

* Feed assumes: **concentrations are “real”**
* Reactor assumes: **ideal gas state defines volume**
* Result: mismatched `V̇`, mismatched `Cᵢ`, zero or nonsense conversion

---

## What You Should Do (Recommended)

### **Single Source of Truth: Molar Flow + T, P**

This is the cleanest and most chemically correct fix.

### **Adopt Option B (with structure)**

#### 1. Feed defines **composition + total flow**, not absolute concentrations

User inputs:

* Total flow (either **mass flow** *or* **total molar flow**)
* Mole fractions (or ratios)
* T, P

#### 2. Convert mass flow → total molar flow (once)

```
MW_mix = Σ(y_i × MW_i)
ṅ_total = ṁ / MW_mix
```

#### 3. Species molar flows

```
ṅ_i = y_i × ṅ_total
```

#### 4. Volumetric flow (single definition, everywhere)

```
V̇ = ṅ_total × R × T / P
```

#### 5. Concentrations (derived, never user-defined)

```
C_i = ṅ_i / V̇ = y_i × P / (R T)
```

Now:

* Feed
* Reactor
* Kinetics

**all see the same state**

---

## What to Remove

* ❌ Density-based volumetric flow for gases
* ❌ Independent “concentration” inputs for gas feeds
* ❌ Recomputing `V̇` in multiple places

---

## If You Want to Keep Concentration Inputs (Not Ideal)

Then you must:

* Treat concentrations as **actual-state concentrations**
* Derive **pressure**, not volume, from them:

```
P = Σ(C_i) × R × T
```

But this removes pressure as an independent input — usually not what you want for Haber–Bosch.

---

## Minimal Code-Level Rule (important)

> **Exactly one module computes volumetric flow. Everyone else consumes it.**

Right now you violate that rule twice.

---

