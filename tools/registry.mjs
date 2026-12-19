// dsh-molbio-tools/tools/registry.mjs — the ordered tool registry.
// Explicit, ordered manifest: never rely on import evaluation order.

import * as sequence from './sequence.mjs';
import * as primers from './primers.mjs';
import * as plasmids from './plasmids.mjs';
import * as cloning from './cloning.mjs';
import * as sequencing from './sequencing.mjs';
import * as protein from './protein.mjs';
import * as alignment from './alignment.mjs';
import * as crispr from './crispr.mjs';
import * as records from './records.mjs';
import * as bench from './bench.mjs';

/** Build every tool definition in the original registration order. */
export function createTools(ctx) {
  return [
  // sequence
  sequence.reverseComplementTool,
  sequence.gcTool,
  sequence.translateTool,
  sequence.restrictionTool,
  sequence.enzymeLookupTool,
  // primers
  primers.primerTmTool,
  primers.primerCheckTool,
  primers.duplexThermoTool,
  // sequencing
  sequencing.qpcrTool,
  sequencing.qpcrCurveTool,
  sequencing.labMathTool,
  // primers
  primers.designPrimersTool,
  primers.intronPrimersTool(ctx),
  primers.taqmanTool(ctx),
  primers.multiplexTool,
  // sequence
  sequence.methylationTool,
  sequence.doubleDigestTool,
  // plasmids
  plasmids.parseGenbankTool(ctx),
  plasmids.plasmidMapTool(ctx),
  plasmids.parseSnapgeneTool(ctx),
  plasmids.plasmidMapFileTool(ctx),
  // cloning
  cloning.uniqueCuttersTool(ctx),
  cloning.cloneSimulateTool(ctx),
  cloning.goldenGateTool(ctx),
  cloning.clonePrimersTool(ctx),
  cloning.mutagenesisTool,
  cloning.silentSiteTool,
  // sequencing
  sequencing.verifySangerTool(ctx),
  // protein
  protein.proteinPropsTool,
  protein.proteinChargeTool(ctx),
  protein.peptideDigestTool,
  protein.codonOptimizeTool,
  protein.helicalWheelTool(ctx),
  protein.hydropathyTool(ctx),
  // sequencing
  sequencing.qpcrEfficiencyTool(ctx),
  sequencing.plotTool(ctx),
  sequencing.virtualGelTool(ctx),
  // alignment
  alignment.alignTool(ctx),
  alignment.msaAlignTool(ctx),
  alignment.conservationTool(ctx),
  alignment.alignmentPostprocessTool(ctx),
  alignment.sequenceLogoTool(ctx),
  // crispr
  crispr.grnaDesignTool(ctx),
  // alignment
  alignment.fastaFastqTool(ctx),
  alignment.batchAnalyzeTool(ctx),
  // bench
  bench.fastqQcTool(ctx),
  // sequence
  sequence.contaminationScreenTool(ctx),
  // bench
  bench.fastqTrimTool(ctx),
  bench.codonUsageTool,
  bench.phylogeneticTreeTool(ctx),
  bench.pcrSimulateTool(ctx),
  bench.gcCompositionTool(ctx),
  // sequence
  sequence.dotplotTool(ctx),
  // cloning
  cloning.extractRegionTool(ctx),
  // records
  records.pubmedAbstractTool(ctx),
  records.bibtexTool(ctx),
  records.protocolAddTool(ctx),
  records.protocolListTool(ctx),
  records.protocolUpdateTool(ctx),
  records.experimentLogTool(ctx),
  records.experimentListTool(ctx),
  records.pubmedSearchTool(ctx),
  records.paperAddTool(ctx),
  records.paperListTool(ctx),
  records.paperUpdateTool(ctx),
  records.paperRemoveTool(ctx),
  // protein
  protein.proteinFeaturesTool,
  protein.signalPeptideTool(ctx),
  protein.antigenicityTool,
  // sequence
  sequence.featureExportTool(ctx),
  sequence.sequenceEditTool(ctx),
  // sequencing
  sequencing.sangerAssembleTool(ctx),
  sequencing.editingOutcomeTool(ctx),
  ].map((tool) => (typeof tool === 'function' ? tool(ctx) : tool));
}
