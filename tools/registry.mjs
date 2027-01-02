// dsh-molbio-tools/tools/registry.mjs — the ordered tool manifest.
// The explicit array is the ONE source of registration order (domain blocks stay
// in their original interleaved order); never rely on import evaluation order.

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
import { SEQUENCE_FILE_INPUTS, withSequenceFileInput } from './sequence-input.mjs';

/**
 * Every domain tool, in the original registration order, with its toolbox id.
 * A toolbox is exactly one domain module; each tool belongs to one toolbox only.
 * @returns {{toolbox: string, definition: object}[]}
 */
export function createToolEntries(ctx) {
  return [
    // sequence
    { toolbox: 'sequence', factory: sequence.reverseComplementTool },
    { toolbox: 'sequence', factory: sequence.gcTool },
    { toolbox: 'sequence', factory: sequence.translateTool },
    { toolbox: 'sequence', factory: sequence.restrictionTool },
    { toolbox: 'sequence', factory: sequence.enzymeLookupTool },
    // primers
    { toolbox: 'primers', factory: primers.primerTmTool },
    { toolbox: 'primers', factory: primers.primerCheckTool },
    { toolbox: 'primers', factory: primers.duplexThermoTool },
    // sequencing
    { toolbox: 'sequencing', factory: sequencing.qpcrTool },
    { toolbox: 'sequencing', factory: sequencing.qpcrCurveTool },
    { toolbox: 'sequencing', factory: sequencing.labMathTool },
    // primers
    { toolbox: 'primers', factory: primers.designPrimersTool },
    { toolbox: 'primers', factory: primers.intronPrimersTool },
    { toolbox: 'primers', factory: primers.taqmanTool },
    { toolbox: 'primers', factory: primers.multiplexTool },
    // sequence
    { toolbox: 'sequence', factory: sequence.methylationTool },
    { toolbox: 'sequence', factory: sequence.doubleDigestTool },
    // plasmids
    { toolbox: 'plasmids', factory: plasmids.parseGenbankTool },
    { toolbox: 'plasmids', factory: plasmids.plasmidMapTool },
    { toolbox: 'plasmids', factory: plasmids.parseSnapgeneTool },
    { toolbox: 'plasmids', factory: plasmids.plasmidMapFileTool },
    // cloning
    { toolbox: 'cloning', factory: cloning.uniqueCuttersTool },
    { toolbox: 'cloning', factory: cloning.cloneSimulateTool },
    { toolbox: 'cloning', factory: cloning.goldenGateTool },
    { toolbox: 'cloning', factory: cloning.clonePrimersTool },
    { toolbox: 'cloning', factory: cloning.mutagenesisTool },
    { toolbox: 'cloning', factory: cloning.silentSiteTool },
    // sequencing
    { toolbox: 'sequencing', factory: sequencing.verifySangerTool },
    // protein
    { toolbox: 'protein', factory: protein.proteinPropsTool },
    { toolbox: 'protein', factory: protein.proteinChargeTool },
    { toolbox: 'protein', factory: protein.peptideDigestTool },
    { toolbox: 'protein', factory: protein.codonOptimizeTool },
    { toolbox: 'protein', factory: protein.helicalWheelTool },
    { toolbox: 'protein', factory: protein.hydropathyTool },
    // sequencing
    { toolbox: 'sequencing', factory: sequencing.qpcrEfficiencyTool },
    { toolbox: 'sequencing', factory: sequencing.plotTool },
    { toolbox: 'sequencing', factory: sequencing.virtualGelTool },
    // alignment
    { toolbox: 'alignment', factory: alignment.alignTool },
    { toolbox: 'alignment', factory: alignment.msaAlignTool },
    { toolbox: 'alignment', factory: alignment.conservationTool },
    { toolbox: 'alignment', factory: alignment.alignmentPostprocessTool },
    { toolbox: 'alignment', factory: alignment.sequenceLogoTool },
    // crispr
    { toolbox: 'crispr', factory: crispr.grnaDesignTool },
    // alignment
    { toolbox: 'alignment', factory: alignment.fastaFastqTool },
    { toolbox: 'alignment', factory: alignment.batchAnalyzeTool },
    // bench
    { toolbox: 'bench', factory: bench.fastqQcTool },
    // sequence
    { toolbox: 'sequence', factory: sequence.contaminationScreenTool },
    // bench
    { toolbox: 'bench', factory: bench.fastqTrimTool },
    { toolbox: 'bench', factory: bench.codonUsageTool },
    { toolbox: 'bench', factory: bench.phylogeneticTreeTool },
    { toolbox: 'bench', factory: bench.pcrSimulateTool },
    { toolbox: 'bench', factory: bench.gcCompositionTool },
    // sequence
    { toolbox: 'sequence', factory: sequence.dotplotTool },
    // cloning
    { toolbox: 'cloning', factory: cloning.extractRegionTool },
    // records
    { toolbox: 'records', factory: records.pubmedAbstractTool },
    { toolbox: 'records', factory: records.bibtexTool },
    { toolbox: 'records', factory: records.protocolAddTool },
    { toolbox: 'records', factory: records.protocolListTool },
    { toolbox: 'records', factory: records.protocolUpdateTool },
    { toolbox: 'records', factory: records.experimentLogTool },
    { toolbox: 'records', factory: records.experimentListTool },
    { toolbox: 'records', factory: records.pubmedSearchTool },
    { toolbox: 'records', factory: records.paperAddTool },
    { toolbox: 'records', factory: records.paperListTool },
    { toolbox: 'records', factory: records.paperUpdateTool },
    { toolbox: 'records', factory: records.paperRemoveTool },
    // protein
    { toolbox: 'protein', factory: protein.proteinFeaturesTool },
    { toolbox: 'protein', factory: protein.signalPeptideTool },
    { toolbox: 'protein', factory: protein.antigenicityTool },
    // sequence
    { toolbox: 'sequence', factory: sequence.featureExportTool },
    { toolbox: 'sequence', factory: sequence.sequenceEditTool },
    // sequencing
    { toolbox: 'sequencing', factory: sequencing.sangerAssembleTool },
    { toolbox: 'sequencing', factory: sequencing.editingOutcomeTool },
    // update: roadmap #22 (protein) and #24 (RNA)
    { toolbox: 'protein', factory: protein.coiledCoilDisorderTool },
    { toolbox: 'sequence', factory: sequence.rnaStructureTool },
  ].map(({ toolbox, factory }) => {
    const definition = typeof factory === 'function' ? factory(ctx) : factory;
    const input = SEQUENCE_FILE_INPUTS[definition.name];
    return {
      toolbox,
      definition: input === undefined ? definition : withSequenceFileInput(ctx, definition, input),
    };
  });
}

/** Every tool definition in the original registration order (eager mode). */
export function createTools(ctx) {
  return createToolEntries(ctx).map((entry) => entry.definition);
}
