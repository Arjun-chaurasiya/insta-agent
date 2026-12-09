import * as fs from 'fs';
import * as path from 'path';
import { execSync } from 'child_process';
import { createCanvas, loadImage, SKRSContext2D } from '@napi-rs/canvas';
import {
  PlannedScene,
  StoryCharacter,
  LocationType,
  TimeOfDay,
  ScreenPosition,
  CharacterExpression,
} from './story-analyzer.js';
import { StoryScript } from '../story-agent.js';

export class MultiCharacterRenderer {
  /**
   * Draws a complete story-driven environment background matching the story location and time of day.
   */
  public static drawEnvironment(
    ctx: SKRSContext2D,
    width: number,
    height: number,
    locationType: LocationType,
    timeOfDay: TimeOfDay,
    frameIdx: number
  ): void {
    // 1. Sky & Ambient Atmosphere
    const skyGrad = ctx.createLinearGradient(0, 0, 0, height * 0.6);
    if (timeOfDay === 'SUNSET') {
      skyGrad.addColorStop(0, '#c2410c');
      skyGrad.addColorStop(0.45, '#ea580c');
      skyGrad.addColorStop(0.8, '#f59e0b');
      skyGrad.addColorStop(1, '#fef08a');
    } else if (timeOfDay === 'NIGHT') {
      skyGrad.addColorStop(0, '#090d16');
      skyGrad.addColorStop(0.6, '#0f172a');
      skyGrad.addColorStop(1, '#1e293b');
    } else if (timeOfDay === 'AFTERNOON') {
      skyGrad.addColorStop(0, '#0284c7');
      skyGrad.addColorStop(0.7, '#38bdf8');
      skyGrad.addColorStop(1, '#bae6fd');
    } else {
      // MORNING (Default)
      skyGrad.addColorStop(0, '#0369a1');
      skyGrad.addColorStop(0.55, '#38bdf8');
      skyGrad.addColorStop(0.85, '#fdba74');
      skyGrad.addColorStop(1, '#fef08a');
    }
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, width, height);

    // Celestial body: Sun or Moon
    if (timeOfDay === 'NIGHT') {
      // Crescent Moon
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(850, 280, 50, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#090d16';
      ctx.beginPath();
      ctx.arc(830, 265, 48, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Radiant Sun
      const sunGlow = ctx.createRadialGradient(850, 300, 20, 850, 300, 220);
      sunGlow.addColorStop(0, 'rgba(254, 240, 138, 0.95)');
      sunGlow.addColorStop(0.5, 'rgba(253, 186, 116, 0.35)');
      sunGlow.addColorStop(1, 'rgba(253, 186, 116, 0)');
      ctx.fillStyle = sunGlow;
      ctx.fillRect(650, 100, 400, 400);
    }

    // 2. Specific Story-Driven Background Environment
    switch (locationType) {
      case 'FOREST':
        this.drawForestEnvironment(ctx, width, height, timeOfDay, frameIdx);
        break;
      case 'SCHOOL':
        this.drawSchoolEnvironment(ctx, width, height, timeOfDay, frameIdx);
        break;
      case 'HOME_INTERIOR':
        this.drawHomeInteriorEnvironment(ctx, width, height, timeOfDay, frameIdx);
        break;
      case 'RIVER_LAKE':
        this.drawRiverEnvironment(ctx, width, height, timeOfDay, frameIdx);
        break;
      case 'MOUNTAIN':
        this.drawMountainEnvironment(ctx, width, height, timeOfDay, frameIdx);
        break;
      case 'FARMLAND':
        this.drawFarmlandEnvironment(ctx, width, height, timeOfDay, frameIdx);
        break;
      case 'PALACE':
        this.drawPalaceEnvironment(ctx, width, height, timeOfDay, frameIdx);
        break;
      case 'INDIAN_VILLAGE':
      default:
        this.drawVillageEnvironment(ctx, width, height, timeOfDay, frameIdx);
        break;
    }
  }

  // --- Specific Environment Generators ---

  private static drawForestEnvironment(ctx: SKRSContext2D, width: number, height: number, time: TimeOfDay, f: number): void {
    // Dense Background Trees
    ctx.fillStyle = '#064e3b';
    ctx.beginPath();
    ctx.arc(150, 850, 420, Math.PI, 0);
    ctx.arc(550, 880, 460, Math.PI, 0);
    ctx.arc(950, 850, 440, Math.PI, 0);
    ctx.fill();

    // Midground Forest Foliage
    ctx.fillStyle = '#047857';
    ctx.beginPath();
    ctx.arc(280, 920, 320, Math.PI, 0);
    ctx.arc(800, 930, 360, Math.PI, 0);
    ctx.fill();

    // Sunbeams / Light Rays filtering through canopy
    ctx.save();
    ctx.fillStyle = 'rgba(254, 240, 138, 0.12)';
    ctx.beginPath();
    ctx.moveTo(850, 150);
    ctx.lineTo(200, height);
    ctx.lineTo(400, height);
    ctx.lineTo(870, 150);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Forest Floor / Lush Mossy Earth
    const ground = ctx.createLinearGradient(0, 920, 0, height);
    ground.addColorStop(0, '#15803d');
    ground.addColorStop(0.4, '#166534');
    ground.addColorStop(1, '#14532d');
    ctx.fillStyle = ground;
    ctx.fillRect(0, 920, width, height - 920);

    // Forest Tree Trunks
    ctx.fillStyle = '#78350f';
    ctx.fillRect(80, 520, 90, 450);
    ctx.fillRect(920, 540, 100, 450);

    // Framing Leaves on top
    ctx.fillStyle = '#065f46';
    ctx.beginPath();
    ctx.arc(0, 100, 350, 0, Math.PI * 0.7);
    ctx.arc(1080, 120, 320, Math.PI * 0.35, Math.PI);
    ctx.fill();
  }

  private static drawVillageEnvironment(ctx: SKRSContext2D, width: number, height: number, time: TimeOfDay, f: number): void {
    // Distant Hills
    ctx.fillStyle = 'rgba(13, 148, 136, 0.35)';
    ctx.beginPath();
    ctx.moveTo(0, 850);
    ctx.bezierCurveTo(250, 680, 500, 720, 750, 650);
    ctx.bezierCurveTo(900, 600, 1000, 630, 1080, 670);
    ctx.lineTo(1080, 1100);
    ctx.lineTo(0, 1100);
    ctx.fill();

    // Trees
    ctx.fillStyle = '#15803d';
    ctx.beginPath();
    ctx.arc(200, 950, 360, Math.PI, 0);
    ctx.arc(880, 980, 420, Math.PI, 0);
    ctx.fill();

    // Traditional Earthen Mud Hut
    ctx.fillStyle = '#9a3412';
    ctx.fillRect(720, 760, 260, 220);
    ctx.fillStyle = '#d97706';
    ctx.beginPath();
    ctx.moveTo(670, 760);
    ctx.lineTo(850, 610);
    ctx.lineTo(1030, 760);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 4;
    ctx.stroke();

    // Ground
    const ground = ctx.createLinearGradient(0, 920, 0, height);
    ground.addColorStop(0, '#16a34a');
    ground.addColorStop(0.3, '#15803d');
    ground.addColorStop(0.7, '#854d0e');
    ground.addColorStop(1, '#3f2c1d');
    ctx.fillStyle = ground;
    ctx.fillRect(0, 920, width, height - 920);

    // Framing foliage
    ctx.fillStyle = '#166534';
    ctx.beginPath();
    ctx.arc(0, 100, 320, 0, Math.PI * 0.7);
    ctx.arc(1080, 150, 300, Math.PI * 0.4, Math.PI);
    ctx.fill();
  }

  private static drawSchoolEnvironment(ctx: SKRSContext2D, width: number, height: number, time: TimeOfDay, f: number): void {
    // School Building (Yellow / Brick)
    ctx.fillStyle = '#fde047';
    ctx.fillRect(100, 650, 880, 350);
    ctx.strokeStyle = '#ca8a04';
    ctx.lineWidth = 6;
    ctx.strokeRect(100, 650, 880, 350);

    // School Windows
    ctx.fillStyle = '#0284c7';
    ctx.fillRect(180, 720, 140, 120);
    ctx.fillRect(760, 720, 140, 120);

    // School Archway Entrance
    ctx.fillStyle = '#78350f';
    ctx.beginPath();
    ctx.arc(540, 780, 90, Math.PI, 0);
    ctx.fillRect(450, 780, 180, 220);
    ctx.fill();

    // School Signboard
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.roundRect(380, 600, 320, 60, 12);
    ctx.fill();
    ctx.fillStyle = '#fef08a';
    ctx.font = 'bold 24px NotoSansDevanagari, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('🏫 प्राथमिक विद्यालय', 540, 640);

    // Courtyard Ground
    ctx.fillStyle = '#d97706';
    ctx.fillRect(0, 960, width, height - 960);
  }

  private static drawHomeInteriorEnvironment(ctx: SKRSContext2D, width: number, height: number, time: TimeOfDay, f: number): void {
    // Interior Clay Walls
    const wallGrad = ctx.createLinearGradient(0, 0, 0, height * 0.6);
    wallGrad.addColorStop(0, '#fed7aa');
    wallGrad.addColorStop(1, '#fdba74');
    ctx.fillStyle = wallGrad;
    ctx.fillRect(0, 0, width, height);

    // Wooden Door
    ctx.fillStyle = '#9a3412';
    ctx.beginPath();
    ctx.roundRect(80, 620, 200, 380, [40, 40, 0, 0]);
    ctx.fill();
    ctx.strokeStyle = '#7c2d12';
    ctx.lineWidth = 5;
    ctx.stroke();

    // Clay Chulha Stove in Corner
    ctx.fillStyle = '#b45309';
    ctx.beginPath();
    ctx.arc(880, 920, 90, Math.PI, 0);
    ctx.fill();

    // Wooden / Earthen Floor
    const floor = ctx.createLinearGradient(0, 920, 0, height);
    floor.addColorStop(0, '#92400e');
    floor.addColorStop(1, '#451a03');
    ctx.fillStyle = floor;
    ctx.fillRect(0, 920, width, height - 920);
  }

  private static drawRiverEnvironment(ctx: SKRSContext2D, width: number, height: number, time: TimeOfDay, f: number): void {
    // Distant Riverbank with Trees
    ctx.fillStyle = '#166534';
    ctx.beginPath();
    ctx.arc(300, 800, 400, Math.PI, 0);
    ctx.arc(850, 820, 450, Math.PI, 0);
    ctx.fill();

    // Calm Water with Ripples
    const water = ctx.createLinearGradient(0, 800, 0, height);
    water.addColorStop(0, '#0284c7');
    water.addColorStop(0.6, '#0369a1');
    water.addColorStop(1, '#075985');
    ctx.fillStyle = water;
    ctx.fillRect(0, 800, width, height - 800);

    // Animated water ripples
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.lineWidth = 3;
    for (let r = 0; r < 5; r++) {
      const rx = (f * 4 + r * 220) % width;
      const ry = 880 + r * 110;
      ctx.beginPath();
      ctx.arc(rx, ry, 60 + r * 15, 0, Math.PI * 0.4);
      ctx.stroke();
    }

    // Riverbank Forefront Grass
    ctx.fillStyle = '#15803d';
    ctx.beginPath();
    ctx.ellipse(540, 1550, 600, 300, 0, 0, Math.PI);
    ctx.fill();
  }

  private static drawMountainEnvironment(ctx: SKRSContext2D, width: number, height: number, time: TimeOfDay, f: number): void {
    // Majestic Mountain Peaks
    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.moveTo(100, 850);
    ctx.lineTo(400, 480);
    ctx.lineTo(700, 850);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#475569';
    ctx.beginPath();
    ctx.moveTo(500, 850);
    ctx.lineTo(800, 420);
    ctx.lineTo(1080, 850);
    ctx.closePath();
    ctx.fill();

    // Rocky Highland Ground
    const ground = ctx.createLinearGradient(0, 850, 0, height);
    ground.addColorStop(0, '#64748b');
    ground.addColorStop(0.4, '#475569');
    ground.addColorStop(1, '#1e293b');
    ctx.fillStyle = ground;
    ctx.fillRect(0, 850, width, height - 850);
  }

  private static drawFarmlandEnvironment(ctx: SKRSContext2D, width: number, height: number, time: TimeOfDay, f: number): void {
    // Open Fields
    ctx.fillStyle = '#15803d';
    ctx.beginPath();
    ctx.arc(200, 880, 350, Math.PI, 0);
    ctx.arc(800, 890, 400, Math.PI, 0);
    ctx.fill();

    // Golden Mustard / Wheat Fields
    const field = ctx.createLinearGradient(0, 880, 0, height);
    field.addColorStop(0, '#facc15');
    field.addColorStop(0.35, '#ca8a04');
    field.addColorStop(1, '#854d0e');
    ctx.fillStyle = field;
    ctx.fillRect(0, 880, width, height - 880);

    // Wooden Farm Fence
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(0, 1020);
    ctx.lineTo(width, 1020);
    ctx.moveTo(0, 1090);
    ctx.lineTo(width, 1090);
    ctx.stroke();
    for (let postX = 80; postX < width; postX += 160) {
      ctx.fillRect(postX, 980, 20, 160);
    }
  }

  private static drawPalaceEnvironment(ctx: SKRSContext2D, width: number, height: number, time: TimeOfDay, f: number): void {
    // Royal Sandstone Palace Walls
    ctx.fillStyle = '#fde68a';
    ctx.fillRect(0, 500, width, 500);

    // Ornate Royal Arches
    ctx.fillStyle = '#d97706';
    ctx.beginPath();
    ctx.arc(300, 720, 150, Math.PI, 0);
    ctx.fillRect(150, 720, 300, 280);
    ctx.arc(780, 720, 150, Math.PI, 0);
    ctx.fillRect(630, 720, 300, 280);
    ctx.fill();

    // Marble Floor
    const floor = ctx.createLinearGradient(0, 950, 0, height);
    floor.addColorStop(0, '#f1f5f9');
    floor.addColorStop(1, '#cbd5e1');
    ctx.fillStyle = floor;
    ctx.fillRect(0, 950, width, height - 950);
  }

  // ---------------------------------------------------------
  // 3. Dynamic Multi-Character Drawing & Animation Engine
  // ---------------------------------------------------------

  /**
   * Draws a specific character (Human or Animal) with speaking mouth, blinking eyes,
   * expressive postures, and proper gaze towards other characters.
   */
  public static drawCharacter(
    ctx: SKRSContext2D,
    char: StoryCharacter,
    position: ScreenPosition,
    action: string,
    expression: CharacterExpression,
    isSpeaking: boolean,
    frameIdx: number,
    gazeTarget: 'TOWARDS_OTHER_CHARACTER' | 'TOWARDS_VIEWER' | 'TOWARDS_GROUND'
  ): void {
    // Calculate horizontal anchor based on assigned screen position
    let posX = 540;
    if (position === 'LEFT') posX = 300;
    else if (position === 'RIGHT') posX = 780;
    else if (position === 'LEFT_CENTER') posX = 390;
    else if (position === 'RIGHT_CENTER') posX = 690;

    // Apply height ratio scaling (1.0 = adult human, 0.75 = child, 0.45 = small animal)
    const scale = char.appearance?.heightRatio || 1.0;
    const bob = Math.sin(frameIdx * 0.3) * 5;
    const posY = 840 + (1 - scale) * 450 + bob;

    // Determine facing direction (Character on Left looks right; Character on Right looks left)
    const facesRight = position === 'LEFT' || position === 'LEFT_CENTER';

    ctx.save();
    ctx.translate(posX, posY);
    ctx.scale(scale, scale);

    if (char.species === 'ANIMAL') {
      this.drawAnimalCharacter(ctx, char, facesRight, expression, isSpeaking, frameIdx);
    } else {
      this.drawHumanCharacter(ctx, char, facesRight, expression, isSpeaking, frameIdx, gazeTarget);
    }

    ctx.restore();
  }

  // --- Human Character Animation ---

  private static drawHumanCharacter(
    ctx: SKRSContext2D,
    char: StoryCharacter,
    facesRight: boolean,
    expression: CharacterExpression,
    isSpeaking: boolean,
    frameIdx: number,
    gazeTarget: string
  ): void {
    const kurtaColor = char.clothing?.primaryColor || '#ea580c';
    const accentColor = char.clothing?.secondaryColor || '#facc15';
    const skinTone = char.appearance?.skinTone || '#fed7aa';
    const hairColor = char.appearance?.hairColor || '#0f172a';

    // Soft Ground Shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
    ctx.beginPath();
    ctx.ellipse(0, 680, 200, 38, 0, 0, Math.PI * 2);
    ctx.fill();

    // Legs & Pajama
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.roundRect(-85, 480, 75, 200, 20);
    ctx.roundRect(10, 480, 75, 200, 20);
    ctx.fill();
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 3.5;
    ctx.stroke();

    // Torso (Kurta)
    const kurtaGrad = ctx.createLinearGradient(-120, 160, 120, 500);
    kurtaGrad.addColorStop(0, kurtaColor);
    kurtaGrad.addColorStop(1, '#7c2d12');
    ctx.fillStyle = kurtaGrad;
    ctx.beginPath();
    ctx.roundRect(-120, 180, 240, 330, 38);
    ctx.fill();
    ctx.strokeStyle = '#7c2d12';
    ctx.lineWidth = 4;
    ctx.stroke();

    // Placket & Buttons
    ctx.fillStyle = accentColor;
    ctx.fillRect(-18, 180, 36, 120);
    ctx.strokeStyle = '#ca8a04';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(-18, 180, 36, 120);

    ctx.fillStyle = '#ffffff';
    for (let b = 0; b < 3; b++) {
      ctx.beginPath();
      ctx.arc(0, 205 + b * 32, 6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Arms
    // Speaking hand gesture vs listening posture
    ctx.save();
    const armAngle = isSpeaking ? (facesRight ? 0.3 : -0.3) + Math.sin(frameIdx * 0.25) * 0.08 : 0.1;
    ctx.rotate(armAngle);
    ctx.fillStyle = kurtaColor;
    ctx.beginPath();
    ctx.roundRect(facesRight ? 80 : -160, 220, 75, 220, 28);
    ctx.fill();
    ctx.stroke();
    // Hand
    ctx.fillStyle = skinTone;
    ctx.beginPath();
    ctx.arc(facesRight ? 118 : -122, 450, 28, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Neck
    ctx.fillStyle = skinTone;
    ctx.fillRect(-30, 140, 60, 50);

    // Head
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.2)';
    ctx.shadowBlur = 15;
    ctx.fillStyle = skinTone;
    ctx.beginPath();
    ctx.ellipse(0, 50, 125, 145, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = '#9a3412';
    ctx.lineWidth = 4;
    ctx.stroke();

    // Hair
    ctx.fillStyle = hairColor;
    ctx.beginPath();
    ctx.arc(0, -10, 138, Math.PI * 0.85, Math.PI * 2.15);
    ctx.fill();

    // Ears
    ctx.fillStyle = skinTone;
    ctx.beginPath();
    ctx.ellipse(-125, 50, 22, 36, 0, 0, Math.PI * 2);
    ctx.ellipse(125, 50, 22, 36, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Eyebrows
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 7;
    ctx.beginPath();
    const browTilt = expression === 'SURPRISED' ? -15 : expression === 'SAD' ? 10 : 0;
    ctx.moveTo(-90, -5 + browTilt);
    ctx.quadraticCurveTo(-50, -20 + browTilt, -15, -8);
    ctx.moveTo(15, -8);
    ctx.quadraticCurveTo(50, -20 + browTilt, 90, -5 + browTilt);
    ctx.stroke();

    // EYES: Natural Blinking Animation
    const isBlinking = (frameIdx % 45) < 3;
    if (isBlinking) {
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(-50, 42, 24, 0.1 * Math.PI, 0.9 * Math.PI);
      ctx.arc(50, 42, 24, 0.1 * Math.PI, 0.9 * Math.PI);
      ctx.stroke();
    } else {
      // Open Expressive Eyes
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.ellipse(-50, 36, 32, 42, 0, 0, Math.PI * 2);
      ctx.ellipse(50, 36, 32, 42, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 4;
      ctx.stroke();

      // Pupils looking towards other character
      const gazeX = facesRight ? 12 : -12;
      ctx.fillStyle = '#451a03';
      ctx.beginPath();
      ctx.arc(-50 + gazeX, 38, 18, 0, Math.PI * 2);
      ctx.arc(50 + gazeX, 38, 18, 0, Math.PI * 2);
      ctx.fill();

      // Sparkle
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(-54 + gazeX, 32, 6, 0, Math.PI * 2);
      ctx.arc(46 + gazeX, 32, 6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Cheeks
    ctx.fillStyle = 'rgba(244, 63, 94, 0.25)';
    ctx.beginPath();
    ctx.ellipse(-75, 75, 22, 14, 0, 0, Math.PI * 2);
    ctx.ellipse(75, 75, 22, 14, 0, 0, Math.PI * 2);
    ctx.fill();

    // Nose
    ctx.strokeStyle = '#c2410c';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.arc(0, 78, 14, 0.2 * Math.PI, 0.8 * Math.PI);
    ctx.stroke();

    // MOUTH: Lip-sync for speaker vs reaction for listener
    if (isSpeaking) {
      const mouthCycle = Math.sin(frameIdx * 0.65);
      if (mouthCycle > 0.05) {
        // Open Talking Mouth
        const mHeight = 14 + mouthCycle * 20;
        ctx.fillStyle = '#881337';
        ctx.beginPath();
        ctx.ellipse(0, 132, 38, mHeight, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#4c0519';
        ctx.lineWidth = 3.5;
        ctx.stroke();
        // Teeth
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(-22, 132 - mHeight + 3, 44, 10);
        // Tongue
        ctx.fillStyle = '#fb7185';
        ctx.beginPath();
        ctx.arc(0, 132 + mHeight - 7, 18, Math.PI, 0);
        ctx.fill();
      } else {
        // Neutral Mouth
        ctx.strokeStyle = '#4c0519';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(0, 126, 30, 0.1 * Math.PI, 0.9 * Math.PI);
        ctx.stroke();
      }
    } else {
      // Listening Reaction
      ctx.strokeStyle = '#4c0519';
      ctx.lineWidth = 5;
      ctx.beginPath();
      if (expression === 'SAD') {
        ctx.arc(0, 140, 26, Math.PI * 1.1, Math.PI * 1.9); // Frown
      } else if (expression === 'SURPRISED') {
        ctx.arc(0, 130, 18, 0, Math.PI * 2); // Small O-shape
      } else {
        ctx.arc(0, 126, 30, 0.1 * Math.PI, 0.9 * Math.PI); // Gentle smile
      }
      ctx.stroke();
    }
  }

  // --- Animal Character Animation (Rabbit / Deer / Pet) ---

  private static drawAnimalCharacter(
    ctx: SKRSContext2D,
    char: StoryCharacter,
    facesRight: boolean,
    expression: CharacterExpression,
    isSpeaking: boolean,
    frameIdx: number
  ): void {
    const furColor = char.appearance?.skinTone || '#ffffff';

    // Shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
    ctx.beginPath();
    ctx.ellipse(0, 680, 170, 34, 0, 0, Math.PI * 2);
    ctx.fill();

    // Rabbit Body
    ctx.fillStyle = furColor;
    ctx.beginPath();
    ctx.ellipse(0, 520, 140, 170, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 4;
    ctx.stroke();

    // Rabbit Head
    ctx.beginPath();
    ctx.arc(0, 320, 115, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Animated Long Ears (Twitch with speech)
    const earTwitch = isSpeaking ? Math.sin(frameIdx * 0.4) * 0.1 : 0;
    // Left Ear
    ctx.save();
    ctx.translate(-45, 230);
    ctx.rotate(-0.15 + earTwitch);
    ctx.fillStyle = furColor;
    ctx.beginPath();
    ctx.ellipse(0, -110, 36, 120, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Pink Inner Ear
    ctx.fillStyle = '#f472b6';
    ctx.beginPath();
    ctx.ellipse(0, -100, 20, 85, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Right Ear
    ctx.save();
    ctx.translate(45, 230);
    ctx.rotate(0.15 - earTwitch);
    ctx.fillStyle = furColor;
    ctx.beginPath();
    ctx.ellipse(0, -110, 36, 120, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#f472b6';
    ctx.beginPath();
    ctx.ellipse(0, -100, 20, 85, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Eyes: Natural Blinking
    const isBlinking = (frameIdx % 45) < 3;
    if (isBlinking) {
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(-40, 305, 18, 0.1 * Math.PI, 0.9 * Math.PI);
      ctx.arc(40, 305, 18, 0.1 * Math.PI, 0.9 * Math.PI);
      ctx.stroke();
    } else {
      ctx.fillStyle = '#be185d'; // Cute ruby/dark eyes
      ctx.beginPath();
      ctx.arc(-40, 305, 20, 0, Math.PI * 2);
      ctx.arc(40, 305, 20, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(-44, 300, 7, 0, Math.PI * 2);
      ctx.arc(36, 300, 7, 0, Math.PI * 2);
      ctx.fill();
    }

    // Cute Pink Nose
    ctx.fillStyle = '#f43f5e';
    ctx.beginPath();
    ctx.ellipse(0, 345, 14, 10, 0, 0, Math.PI * 2);
    ctx.fill();

    // Whiskers
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-25, 345);
    ctx.lineTo(-95, 335);
    ctx.moveTo(-25, 355);
    ctx.lineTo(-95, 360);
    ctx.moveTo(25, 345);
    ctx.lineTo(95, 335);
    ctx.moveTo(25, 355);
    ctx.lineTo(95, 360);
    ctx.stroke();

    // Mouth / Speaking
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 4;
    if (isSpeaking) {
      ctx.fillStyle = '#881337';
      ctx.beginPath();
      ctx.arc(0, 375, 18, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(-14, 370, 16, 0.1 * Math.PI, 0.9 * Math.PI);
      ctx.arc(14, 370, 16, 0.1 * Math.PI, 0.9 * Math.PI);
      ctx.stroke();
    }
  }

  // ---------------------------------------------------------
  // 4. Multi-Character Scene Video Compiler & Cinematic VFX
  // ---------------------------------------------------------

  /**
   * Draws atmospheric volumetric lighting (sun shafts, golden hour warmth, or moonbeams).
   */
  public static drawAtmosphericLighting(
    ctx: SKRSContext2D,
    width: number,
    height: number,
    timeOfDay: TimeOfDay,
    f: number
  ): void {
    ctx.save();
    if (timeOfDay === 'NIGHT') {
      // Ethereal silver-blue moonlight shaft
      ctx.globalAlpha = 0.12 + Math.sin(f * 0.08) * 0.03;
      const moonBeam = ctx.createLinearGradient(830, 260, 350, 1500);
      moonBeam.addColorStop(0, 'rgba(186, 230, 253, 0.45)');
      moonBeam.addColorStop(0.5, 'rgba(186, 230, 253, 0.18)');
      moonBeam.addColorStop(1, 'rgba(186, 230, 253, 0)');
      ctx.fillStyle = moonBeam;
      ctx.beginPath();
      ctx.moveTo(830, 260);
      ctx.lineTo(120, height);
      ctx.lineTo(550, height);
      ctx.lineTo(890, 280);
      ctx.closePath();
      ctx.fill();
    } else if (timeOfDay === 'SUNSET') {
      // Golden hour horizontal atmospheric warmth
      ctx.globalAlpha = 0.18 + Math.sin(f * 0.06) * 0.04;
      const sunsetBeam = ctx.createLinearGradient(0, 500, 0, 1400);
      sunsetBeam.addColorStop(0, 'rgba(249, 115, 22, 0.25)');
      sunsetBeam.addColorStop(0.5, 'rgba(245, 158, 11, 0.15)');
      sunsetBeam.addColorStop(1, 'rgba(239, 68, 68, 0)');
      ctx.fillStyle = sunsetBeam;
      ctx.fillRect(0, 500, width, 900);
    } else {
      // Morning / Afternoon: Volumetric Sunbeams (God rays)
      ctx.globalAlpha = 0.14 + Math.sin(f * 0.07) * 0.03;
      const rayGrad = ctx.createLinearGradient(850, 150, 300, height);
      rayGrad.addColorStop(0, 'rgba(254, 240, 138, 0.65)');
      rayGrad.addColorStop(0.5, 'rgba(253, 186, 116, 0.22)');
      rayGrad.addColorStop(1, 'rgba(254, 240, 138, 0)');
      ctx.fillStyle = rayGrad;

      // Primary Beam
      ctx.beginPath();
      ctx.moveTo(850, 150);
      ctx.lineTo(80, height);
      ctx.lineTo(440, height);
      ctx.lineTo(920, 150);
      ctx.closePath();
      ctx.fill();

      // Secondary Beam
      ctx.beginPath();
      ctx.moveTo(850, 150);
      ctx.lineTo(520, height);
      ctx.lineTo(820, height);
      ctx.lineTo(960, 150);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  /**
   * Draws drifting cinematic atmospheric particles (dust motes, golden embers, or fireflies).
   */
  public static drawFloatingParticles(
    ctx: SKRSContext2D,
    width: number,
    height: number,
    timeOfDay: TimeOfDay,
    f: number
  ): void {
    ctx.save();
    const particleCount = 18;
    for (let i = 0; i < particleCount; i++) {
      const x0 = (i * 137.5 + 80) % width;
      const y0 = ((i * 89.3 + 450) % 850) + 400;
      const px = (x0 + Math.sin(f * 0.04 + i) * 28 + f * 0.6) % width;
      const py = y0 - (f * 1.3) + Math.cos(f * 0.05 + i) * 16;
      const rad = 2.0 + (i % 3) * 1.2;

      if (timeOfDay === 'NIGHT') {
        // Glowing pulsing bioluminescent fireflies
        const pulse = 0.45 + Math.sin(f * 0.16 + i * 1.3) * 0.35;
        const glow = ctx.createRadialGradient(px, py, 1, px, py, rad * 3.5);
        glow.addColorStop(0, `rgba(167, 243, 208, ${pulse})`);
        glow.addColorStop(0.5, `rgba(52, 211, 153, ${pulse * 0.4})`);
        glow.addColorStop(1, 'rgba(16, 185, 129, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(px, py, rad * 3.5, 0, Math.PI * 2);
        ctx.fill();
      } else if (timeOfDay === 'SUNSET') {
        // Golden glowing amber pollen / embers
        const pulse = 0.35 + Math.sin(f * 0.1 + i) * 0.2;
        ctx.fillStyle = `rgba(253, 224, 71, ${pulse})`;
        ctx.beginPath();
        ctx.arc(px, py, rad, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Warm sunlit dust motes
        const pulse = 0.28 + Math.sin(f * 0.08 + i) * 0.15;
        ctx.fillStyle = `rgba(254, 240, 138, ${pulse})`;
        ctx.beginPath();
        ctx.arc(px, py, rad, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  /**
   * Draws soft foreground framing silhouettes (branches/leaves) creating depth of field.
   */
  public static drawForegroundParallax(
    ctx: SKRSContext2D,
    width: number,
    height: number,
    locationType: LocationType,
    timeOfDay: TimeOfDay,
    f: number,
    progress: number
  ): void {
    ctx.save();
    const pShift = progress * 24;
    const sway = Math.sin(f * 0.08) * 0.02;

    const leafColor = timeOfDay === 'NIGHT' ? '#09141f' : '#042f2e';
    ctx.fillStyle = leafColor;

    // Top-Left Foreground Branch with Parallax
    ctx.save();
    ctx.translate(-20 + pShift, -20);
    ctx.rotate(sway);
    ctx.beginPath();
    ctx.arc(0, 0, 220, 0, Math.PI * 0.55);
    ctx.arc(100, 40, 140, 0, Math.PI * 0.45);
    ctx.fill();
    ctx.restore();

    // Top-Right Foreground Foliage
    ctx.save();
    ctx.translate(width + 20 - pShift, -10);
    ctx.rotate(-sway);
    ctx.beginPath();
    ctx.arc(0, 0, 240, Math.PI * 0.45, Math.PI);
    ctx.arc(-80, 50, 150, Math.PI * 0.55, Math.PI);
    ctx.fill();
    ctx.restore();

    ctx.restore();
  }

  /**
   * Applies cinematic edge vignette and time-of-day film color grading wash.
   */
  public static drawCinematicGradeAndVignette(
    ctx: SKRSContext2D,
    width: number,
    height: number,
    timeOfDay: TimeOfDay
  ): void {
    ctx.save();

    // 1. Cinematic Radial Vignette
    const vig = ctx.createRadialGradient(width / 2, 950, 360, width / 2, 950, 1080);
    vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vig.addColorStop(0.65, 'rgba(0, 0, 0, 0.08)');
    vig.addColorStop(1, 'rgba(0, 0, 0, 0.40)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, width, height);

    // 2. Cinematic Film Color Grade Wash
    if (timeOfDay === 'SUNSET') {
      ctx.fillStyle = 'rgba(249, 115, 22, 0.065)'; // Golden Hour warmth
    } else if (timeOfDay === 'NIGHT') {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.12)';    // Moody midnight teal
    } else if (timeOfDay === 'AFTERNOON') {
      ctx.fillStyle = 'rgba(56, 189, 248, 0.025)'; // Radiant daylight
    } else {
      ctx.fillStyle = 'rgba(251, 191, 36, 0.035)'; // Warm sunrise gold
    }
    ctx.fillRect(0, 0, width, height);

    ctx.restore();
  }

  /**
   * Renders a 15 FPS multi-character animated scene with story-driven backgrounds,
   * active speaker lip-sync, and synchronized audio.
   */
  public static async renderMultiCharacterSceneClip(
    scene: PlannedScene,
    characters: StoryCharacter[],
    script: StoryScript,
    spokenAudioPath: string,
    durationSec: number,
    outputClipPath: string,
    tmpDir: string
  ): Promise<void> {
    const width = 1080;
    const height = 1920;
    const fps = 15;
    const totalFrames = Math.max(15, Math.ceil(durationSec * fps));

    const frameDir = path.join(tmpDir, `multi_scene_${scene.sceneNumber}_${Date.now()}`);
    fs.mkdirSync(frameDir, { recursive: true });

    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext('2d');

    // Pre-map character IDs to objects
    const charMap = new Map<string, StoryCharacter>();
    characters.forEach(c => charMap.set(c.id, c));

    for (let f = 0; f < totalFrames; f++) {
      const progress = f / Math.max(1, totalFrames);

      // --- LAYER 1: Cinematic Camera Movement (Ken Burns Push-in & Lateral Drift) ---
      ctx.save();
      const camZoom = 1.0 + progress * 0.032; // Smooth 3.2% cinematic push
      const panDirection = (scene.sceneNumber % 2 === 0 ? -1 : 1);
      const camPanX = Math.sin(progress * Math.PI) * 14 * panDirection;
      const camPanY = -progress * 16;
      ctx.translate(width / 2 + camPanX, 950 + camPanY);
      ctx.scale(camZoom, camZoom);
      ctx.translate(-width / 2, -950);

      // 1. Draw Story-Driven Environment (Full-bleed, 0 to 1080, 0 to 1920)
      this.drawEnvironment(ctx, width, height, scene.locationType, scene.timeOfDay, f);

      // 2. Atmospheric Volumetric Lighting (Sunbeams / Moonbeams)
      this.drawAtmosphericLighting(ctx, width, height, scene.timeOfDay, f);

      // 3. Draw ALL Planned Characters Present in this Scene
      for (const charState of scene.charactersPresent) {
        const charObj = charMap.get(charState.characterId) || characters[0];
        if (charObj) {
          this.drawCharacter(
            ctx,
            charObj,
            charState.position,
            charState.action,
            charState.expression,
            charState.isSpeaking,
            f,
            charState.gazeTarget
          );
        }
      }

      // 4. Drifting Atmospheric Particles (Dust motes / Golden embers / Fireflies)
      this.drawFloatingParticles(ctx, width, height, scene.timeOfDay, f);

      ctx.restore(); // End Camera Transform

      // --- LAYER 2: Foreground Parallax Depth Framing ---
      this.drawForegroundParallax(ctx, width, height, scene.locationType, scene.timeOfDay, f, progress);

      // --- LAYER 3: Cinematic Vignette & Color Grading Overlay ---
      this.drawCinematicGradeAndVignette(ctx, width, height, scene.timeOfDay);

      // --- LAYER 4: Top Floating Glass Pill Badge (Glassmorphic) ---
      const pillW = 600;
      const pillH = 68;
      const pillX = (width - pillW) / 2;
      const pillY = 75;

      const pillGrad = ctx.createLinearGradient(pillX, pillY, pillX, pillY + pillH);
      pillGrad.addColorStop(0, 'rgba(15, 23, 42, 0.92)');
      pillGrad.addColorStop(1, 'rgba(30, 41, 59, 0.85)');
      ctx.fillStyle = pillGrad;
      ctx.beginPath();
      ctx.roundRect(pillX, pillY, pillW, pillH, 34);
      ctx.fill();

      ctx.strokeStyle = (script.isMultiPart && script.partNumber === 1 && scene.sceneNumber === 4)
        ? 'rgba(239, 68, 68, 0.90)'
        : 'rgba(245, 158, 11, 0.90)';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.8)';
      ctx.shadowBlur = 8;
      ctx.fillStyle = '#fbbf24';
      ctx.font = 'bold 28px NotoSansDevanagari, sans-serif';
      ctx.textAlign = 'center';
      const topText = `✨ ${script.hindiTitle} • ${script.partLabel}`.slice(0, 36);
      ctx.fillText(topText, width / 2, pillY + 45);
      ctx.restore();

      // --- LAYER 5: Lower-Third Floating Subtitle Capsule (Glassmorphic) ---
      const capX = 60;
      const capY = 1420;
      const capW = 960;
      const capH = 280;

      const capGrad = ctx.createLinearGradient(capX, capY, capX, capY + capH);
      capGrad.addColorStop(0, 'rgba(10, 15, 29, 0.92)');
      capGrad.addColorStop(1, 'rgba(15, 23, 42, 0.88)');
      ctx.fillStyle = capGrad;
      ctx.beginPath();
      ctx.roundRect(capX, capY, capW, capH, 28);
      ctx.fill();

      const isCliff = (script.isMultiPart && script.partNumber === 1 && scene.sceneNumber === 4);
      ctx.strokeStyle = isCliff ? 'rgba(239, 68, 68, 0.88)' : 'rgba(245, 158, 11, 0.80)';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      // Left Accent Bar
      ctx.fillStyle = isCliff ? '#ef4444' : '#f59e0b';
      ctx.beginPath();
      ctx.roundRect(capX + 35, capY + 38, 6, 42, 3);
      ctx.fill();

      // Scene Headline with Pulse Indicator
      ctx.fillStyle = '#f59e0b';
      ctx.font = 'bold 26px NotoSansDevanagari, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(`📖 दृश्य ${scene.sceneNumber}: ${scene.headline}`, capX + 55, capY + 68);

      // Subtitle Line 1 (Crisp White with Cinematic Shadow)
      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.8)';
      ctx.shadowBlur = 8;
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 42px NotoSansDevanagari, sans-serif';
      ctx.fillText(scene.captionText.slice(0, 32), capX + 45, capY + 148);

      // Subtitle Line 2 (Vibrant Amber with Cinematic Shadow)
      ctx.fillStyle = '#fde047';
      ctx.fillText(scene.captionText.slice(32, 68) || 'आगे क्या हुआ जानने के लिए देखिए...', capX + 45, capY + 220);
      ctx.restore();

      // Minimal Watermark
      ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
      ctx.font = '20px NotoSansDevanagari, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`कहानी की दुनिया • @kahanikiduniya58`, width / 2, 1750);

      const frameFile = path.join(frameDir, `frame_${String(f).padStart(4, '0')}.png`);
      fs.writeFileSync(frameFile, canvas.toBuffer('image/png'));
    }

    // Compile into clip with exact audio duration and fade
    const fadeDur = 0.2;
    const fadeOutStart = Math.max(0.1, durationSec - fadeDur);

    const cmd = `ffmpeg -y -framerate ${fps} -i "${frameDir}/frame_%04d.png" -i "${spokenAudioPath}" -vf "fade=t=in:st=0:d=${fadeDur},fade=t=out:st=${fadeOutStart}:d=${fadeDur}" -t ${durationSec} -c:v libx264 -preset fast -pix_fmt yuv420p -c:a aac -b:a 192k -ar 44100 -shortest "${outputClipPath}"`;
    execSync(cmd, { stdio: 'pipe' });

    try {
      fs.rmSync(frameDir, { recursive: true, force: true });
    } catch (_) {}
  }

  /**
   * Renders a cinematic 15 FPS scene using authentic high-resolution storybook illustrations
   * with fluid Ken Burns camera movement, volumetric light rays, drifting atmospheric particles,
   * foreground depth framing, and glassmorphic Hindi subtitles.
   */
  public static async renderIllustrationSceneClip(
    scene: PlannedScene,
    illustrationPath: string,
    script: StoryScript,
    spokenAudioPath: string,
    durationSec: number,
    outputClipPath: string,
    tmpDir: string
  ): Promise<void> {
    const width = 1080;
    const height = 1920;
    const fps = 15;
    const totalFrames = Math.max(15, Math.ceil(durationSec * fps));

    const frameDir = path.join(tmpDir, `ill_scene_${scene.sceneNumber}_${Date.now()}`);
    fs.mkdirSync(frameDir, { recursive: true });

    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext('2d');

    const img = await loadImage(illustrationPath);

    // Calculate aspect fill crop parameters (center crop to 9:16)
    const imgRatio = img.width / img.height;
    const targetRatio = width / height;

    let srcW = img.width;
    let srcH = img.height;
    let srcX = 0;
    let srcY = 0;

    if (imgRatio > targetRatio) {
      srcW = img.height * targetRatio;
      srcX = (img.width - srcW) / 2;
    } else {
      srcH = img.width / targetRatio;
      srcY = (img.height - srcH) / 2;
    }

    for (let f = 0; f < totalFrames; f++) {
      const progress = f / Math.max(1, totalFrames);

      // --- LAYER 1: Cinematic Ken Burns Camera Motion ---
      ctx.save();
      const zoom = 1.0 + progress * 0.055; // 5.5% smooth cinematic push-in
      const panDir = scene.sceneNumber % 2 === 0 ? -1 : 1;
      const panX = Math.sin(progress * Math.PI) * 22 * panDir;
      const panY = -progress * 25;

      ctx.translate(width / 2 + panX, height / 2 + panY);
      ctx.scale(zoom, zoom);
      ctx.translate(-width / 2, -height / 2);

      // Draw high-resolution story illustration with aspect fill
      ctx.drawImage(img, srcX, srcY, srcW, srcH, 0, 0, width, height);

      // Atmospheric Volumetric Light Rays
      this.drawAtmosphericLighting(ctx, width, height, scene.timeOfDay, f);

      // Drifting Atmospheric Particles (dust motes / fireflies / embers)
      this.drawFloatingParticles(ctx, width, height, scene.timeOfDay, f);

      ctx.restore(); // End Camera

      // --- LAYER 2: Foreground Parallax Depth Framing ---
      this.drawForegroundParallax(ctx, width, height, scene.locationType, scene.timeOfDay, f, progress);

      // --- LAYER 3: Cinematic Vignette & Color Grading Overlay ---
      this.drawCinematicGradeAndVignette(ctx, width, height, scene.timeOfDay);

      // --- LAYER 4: Top Floating Glass Pill Badge (Glassmorphic) ---
      const pillW = 600;
      const pillH = 68;
      const pillX = (width - pillW) / 2;
      const pillY = 75;

      const pillGrad = ctx.createLinearGradient(pillX, pillY, pillX, pillY + pillH);
      pillGrad.addColorStop(0, 'rgba(15, 23, 42, 0.92)');
      pillGrad.addColorStop(1, 'rgba(30, 41, 59, 0.85)');
      ctx.fillStyle = pillGrad;
      ctx.beginPath();
      ctx.roundRect(pillX, pillY, pillW, pillH, 34);
      ctx.fill();

      ctx.strokeStyle = (script.isMultiPart && script.partNumber === 1 && scene.sceneNumber === 4)
        ? 'rgba(239, 68, 68, 0.90)'
        : 'rgba(245, 158, 11, 0.90)';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.8)';
      ctx.shadowBlur = 8;
      ctx.fillStyle = '#fbbf24';
      ctx.font = 'bold 28px NotoSansDevanagari, sans-serif';
      ctx.textAlign = 'center';
      const topText = `✨ ${script.hindiTitle} • ${script.partLabel}`.slice(0, 36);
      ctx.fillText(topText, width / 2, pillY + 45);
      ctx.restore();

      // --- LAYER 5: Lower-Third Floating Subtitle Capsule (Glassmorphic) ---
      const capX = 60;
      const capY = 1420;
      const capW = 960;
      const capH = 280;

      const capGrad = ctx.createLinearGradient(capX, capY, capX, capY + capH);
      capGrad.addColorStop(0, 'rgba(10, 15, 29, 0.92)');
      capGrad.addColorStop(1, 'rgba(15, 23, 42, 0.88)');
      ctx.fillStyle = capGrad;
      ctx.beginPath();
      ctx.roundRect(capX, capY, capW, capH, 28);
      ctx.fill();

      const isCliff = (script.isMultiPart && script.partNumber === 1 && scene.sceneNumber === 4);
      ctx.strokeStyle = isCliff ? 'rgba(239, 68, 68, 0.88)' : 'rgba(245, 158, 11, 0.80)';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      // Left Accent Bar
      ctx.fillStyle = isCliff ? '#ef4444' : '#f59e0b';
      ctx.beginPath();
      ctx.roundRect(capX + 35, capY + 38, 6, 42, 3);
      ctx.fill();

      // Scene Headline with Pulse Indicator
      ctx.fillStyle = '#f59e0b';
      ctx.font = 'bold 26px NotoSansDevanagari, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(`📖 दृश्य ${scene.sceneNumber}: ${scene.headline}`, capX + 55, capY + 68);

      // Subtitle Line 1 (Crisp White with Cinematic Shadow)
      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.8)';
      ctx.shadowBlur = 8;
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 42px NotoSansDevanagari, sans-serif';
      ctx.fillText(scene.captionText.slice(0, 32), capX + 45, capY + 148);

      // Subtitle Line 2 (Vibrant Amber with Cinematic Shadow)
      ctx.fillStyle = '#fde047';
      ctx.fillText(scene.captionText.slice(32, 68) || 'आगे क्या हुआ जानने के लिए देखिए...', capX + 45, capY + 220);
      ctx.restore();

      // Minimal Watermark
      ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
      ctx.font = '20px NotoSansDevanagari, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`कहानी की दुनिया • @kahanikiduniya58`, width / 2, 1750);

      const frameFile = path.join(frameDir, `frame_${String(f).padStart(4, '0')}.png`);
      fs.writeFileSync(frameFile, canvas.toBuffer('image/png'));
    }

    const fadeDur = 0.2;
    const fadeOutStart = Math.max(0.1, durationSec - fadeDur);

    const cmd = `ffmpeg -y -framerate ${fps} -i "${frameDir}/frame_%04d.png" -i "${spokenAudioPath}" -vf "fade=t=in:st=0:d=${fadeDur},fade=t=out:st=${fadeOutStart}:d=${fadeDur}" -t ${durationSec} -c:v libx264 -preset fast -pix_fmt yuv420p -c:a aac -b:a 192k -ar 44100 -shortest "${outputClipPath}"`;
    execSync(cmd, { stdio: 'pipe' });

    try {
      fs.rmSync(frameDir, { recursive: true, force: true });
    } catch (_) {}
  }

  private static wrapText(ctx: SKRSContext2D, text: string, maxWidth: number): string[] {
    const words = text.split(/\s+/);
    const lines: string[] = [];
    let cur = '';
    for (const w of words) {
      const candidate = cur ? `${cur} ${w}` : w;
      if (ctx.measureText(candidate).width > maxWidth && cur) {
        lines.push(cur);
        cur = w;
      } else {
        cur = candidate;
      }
    }
    if (cur) lines.push(cur);
    return lines;
  }

  public static segmentNarrationIntoTimedChunks(
    narration: string,
    totalDurationSec: number
  ): Array<{ text: string; startSec: number; endSec: number }> {
    const sentences = narration
      .replace(/([।!?\n])/g, '$1|')
      .split('|')
      .map(s => s.trim())
      .filter(s => s.length > 0);

    if (sentences.length <= 1) {
      return [{ text: narration, startSec: 0, endSec: totalDurationSec }];
    }

    const totalChars = sentences.reduce((sum, s) => sum + s.length, 0);
    const speechBudget = Math.max(1, totalDurationSec - 0.8);
    const chunks: Array<{ text: string; startSec: number; endSec: number }> = [];
    let curStart = 0;

    for (let i = 0; i < sentences.length; i++) {
      const s = sentences[i];
      const dur = (s.length / totalChars) * speechBudget;
      const end =
        i === sentences.length - 1 ? totalDurationSec : Math.round((curStart + dur) * 10) / 10;
      chunks.push({
        text: s,
        startSec: Math.round(curStart * 10) / 10,
        endSec: end,
      });
      curStart = end;
    }
    return chunks;
  }

  /**
   * Overlays spoken Hindi audio, glassmorphic subtitle capsule, and top pill badge
   * onto an AI-generated video clip with dynamic sentence-by-sentence animation.
   */
  public static async burnSubtitlesAndAudioOnAIVideo(
    rawVideoPath: string,
    scene: PlannedScene,
    script: StoryScript,
    spokenAudioPath: string,
    durationSec: number,
    outputClipPath: string,
    tmpDir: string,
    spokenText?: string
  ): Promise<void> {
    const width = 1080;
    const height = 1920;

    const fullText = spokenText || scene.captionText;
    const chunks = MultiCharacterRenderer.segmentNarrationIntoTimedChunks(fullText, durationSec);
    const overlayPngs: string[] = [];

    // Render an animated HUD overlay card for each spoken sentence chunk
    for (let c = 0; c < chunks.length; c++) {
      const chunk = chunks[c];
      const overlayCanvas = createCanvas(width, height);
      const ctx = overlayCanvas.getContext('2d');

      // 1. Top Pill Badge
      const pillW = 600;
      const pillH = 68;
      const pillX = (width - pillW) / 2;
      const pillY = 75;

      const pillGrad = ctx.createLinearGradient(pillX, pillY, pillX, pillY + pillH);
      pillGrad.addColorStop(0, 'rgba(15, 23, 42, 0.92)');
      pillGrad.addColorStop(1, 'rgba(30, 41, 59, 0.85)');
      ctx.fillStyle = pillGrad;
      ctx.beginPath();
      ctx.roundRect(pillX, pillY, pillW, pillH, 34);
      ctx.fill();

      const isCliff = script.isMultiPart && script.partNumber === 1 && scene.sceneNumber === 4;
      ctx.strokeStyle = isCliff ? 'rgba(239, 68, 68, 0.90)' : 'rgba(245, 158, 11, 0.90)';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.8)';
      ctx.shadowBlur = 8;
      ctx.fillStyle = '#fbbf24';
      ctx.font = 'bold 28px NotoSansDevanagari, sans-serif';
      ctx.textAlign = 'center';
      const topText = `✨ ${script.hindiTitle} • ${script.partLabel}`.slice(0, 36);
      ctx.fillText(topText, width / 2, pillY + 45);
      ctx.restore();

      // 2. Dynamic Subtitle Capsule
      const capX = 60;
      const capY = 1420;
      const capW = 960;
      const capH = 280;

      const capGrad = ctx.createLinearGradient(capX, capY, capX, capY + capH);
      capGrad.addColorStop(0, 'rgba(10, 15, 29, 0.94)');
      capGrad.addColorStop(1, 'rgba(15, 23, 42, 0.90)');
      ctx.fillStyle = capGrad;
      ctx.beginPath();
      ctx.roundRect(capX, capY, capW, capH, 28);
      ctx.fill();

      ctx.strokeStyle = isCliff ? 'rgba(239, 68, 68, 0.88)' : 'rgba(245, 158, 11, 0.85)';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      ctx.fillStyle = isCliff ? '#ef4444' : '#f59e0b';
      ctx.beginPath();
      ctx.roundRect(capX + 35, capY + 38, 6, 42, 3);
      ctx.fill();

      ctx.fillStyle = '#f59e0b';
      ctx.font = 'bold 26px NotoSansDevanagari, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(`📖 दृश्य ${scene.sceneNumber}: ${scene.headline}`, capX + 55, capY + 68);

      // Multi-line wrapped subtitles for the CURRENT spoken chunk
      const subtitleLines = MultiCharacterRenderer.wrapText(ctx, chunk.text, capW - 90);

      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.95)';
      ctx.shadowBlur = 10;
      ctx.font = 'bold 36px NotoSansDevanagari, sans-serif';

      let curY = capY + 130;
      for (let l = 0; l < Math.min(subtitleLines.length, 3); l++) {
        ctx.fillStyle = l === 0 ? '#ffffff' : '#fde047';
        ctx.fillText(subtitleLines[l], capX + 45, curY);
        curY += 50;
      }
      ctx.restore();

      // Channel Watermark
      ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
      ctx.font = '20px NotoSansDevanagari, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`कहानी की दुनिया • @kahanikiduniya58`, width / 2, 1750);

      const overlayPng = path.join(tmpDir, `ai_overlay_${scene.sceneNumber}_chk_${c}_${Date.now()}.png`);
      fs.writeFileSync(overlayPng, overlayCanvas.toBuffer('image/png'));
      overlayPngs.push(overlayPng);
    }

    try {
      // Build dynamic timeline filter: overlays switch synchronously as each sentence is spoken
      let filterComplex = `[0:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920[v0];`;
      let currentV = 'v0';

      for (let c = 0; c < chunks.length; c++) {
        const nextV = c === chunks.length - 1 ? 'v' : `v${c + 1}`;
        const inputIdx = c + 1; // 0 is rawVideo, 1..N are overlays
        const start = chunks[c].startSec;
        const end = chunks[c].endSec;
        const enableClause =
          c === chunks.length - 1 ? `gte(t,${start})` : `between(t,${start},${end})`;

        filterComplex += `[${currentV}][${inputIdx}:v]overlay=0:0:enable='${enableClause}'[${nextV}];`;
        currentV = nextV;
      }

      const audioInputIdx = chunks.length + 1;
      filterComplex += `[${audioInputIdx}:a]apad=pad_dur=0.8[a]`;

      const inputArgs = [
        `-y -stream_loop -1 -i "${rawVideoPath}"`,
        ...overlayPngs.map(p => `-i "${p}"`),
        `-i "${spokenAudioPath}"`,
      ].join(' ');

      const cmd = `ffmpeg ${inputArgs} -filter_complex "${filterComplex}" -map "[v]" -map "[a]" -t ${durationSec} -c:v libx264 -preset medium -crf 17 -pix_fmt yuv420p -r 30 -c:a aac -b:a 192k -ar 48000 "${outputClipPath}"`;
      execSync(cmd, { stdio: 'pipe' });
    } finally {
      overlayPngs.forEach(p => {
        try {
          if (fs.existsSync(p)) fs.unlinkSync(p);
        } catch (_) {}
      });
    }
  }
}
