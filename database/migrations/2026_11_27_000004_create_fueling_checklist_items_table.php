<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('fueling_checklist_items', function (Blueprint $table) {
            $table->id();
            $table->foreignId('fueling_plan_id')->constrained()->cascadeOnDelete();
            $table->string('name', 120);
            $table->boolean('is_checked')->default(false);
            $table->unsignedInteger('sequence')->default(0);
            $table->timestamps();

            $table->index(['fueling_plan_id', 'sequence']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('fueling_checklist_items');
    }
};
